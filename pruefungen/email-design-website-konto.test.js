/* ==========================================================================
   Crystal E-Mail-Design: Website & Konto (Unit-Tests)

   HINWEIS ZUR PARALLELENTWICKLUNG:
   Bis `server/lib/email-design/{konfig,layout}.mjs` im Hauptzweig liegen,
   ersetzt der lokal begrenzte Vitest-Mock unten exakt den vereinbarten
   Layout-Vertrag (kein Fake-Produktionscode im Repo). Nach dem Merge der
   Basismodule wird der Mock-Block durch die echten Module ersetzt und
   derselbe Testlauf nochmals gegen das reale Layout geprüft.

   Prüft u. a.:
     - Alle 7 Website-Vorlagen & alle 9 Konto-Vorlagen (Registry + ID-Prüfung)
     - XSS / HTML-Injection in Name, Unternehmen, Nachricht, Termin, Betrieb,
       Fallkennung, Änderung, URL-Feldern (javascript:/data:/vbscript:)
     - Header-Injection (CR/LF/NUL/Bidi) in Betreff, replyTo und Feldern
     - Kein Echo frei eingegebener Formularwerte in externen Bestätigungen
     - Keine erfundenen Bearbeitungsfristen in externen Bestätigungen
     - Kein interner Pfad / kein DATENSCHUTZ-ENTWURF / kein .md-Verweis;
       Löschhinweis ausschließlich über interneLoeschNotiz
     - Keine erfundenen GmbH/HRB/USt-IdNr./Steuernummern oder Geschlechtsanreden
     - Keine Passwörter, Tokens oder Bestätigungscodes in Betreff oder Preheader
     - Besucher-Adresse niemals als From:, nur als validiertes Reply-To
     - Fehlende optionale Felder, lange Namen (Truncation), Umlaute (UTF-8),
       Plain-Text-Äquivalenz sowie Fail-safe-Fallback bei Layout-Fehler
   ========================================================================== */

import { describe, it, expect, beforeEach, vi } from "vitest";

const erfassteLayoutAufrufe = [];
let layoutSollWerfen = false;

/* TEMPORÄRER BASISMODUL-MOCK (bis server/lib/email-design/{konfig,layout}.mjs gemergt sind). */
vi.mock("../server/lib/email-design/konfig.mjs", () => ({
  emailKonfig: () => ({
    marke: "CENTRIC",
    produktName: "CENTRIC",
    kontaktMail: "info@centric-dienstplanung.de",
    websiteUrl: "https://centric-dienstplanung.de",
    appUrl: "https://app.centric-dienstplanung.de",
    datenschutzUrl: "https://centric-dienstplanung.de/datenschutz",
    impressumUrl: "https://centric-dienstplanung.de/impressum",
    kontaktUrl: "https://centric-dienstplanung.de/kontakt",
    betreiberAngabe: "",
    pflichtAngaben: "",
  }),
}));

vi.mock("../server/lib/email-design/layout.mjs", () => {
  const escapeHtml = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const sichereUrl = (u) => {
    const roh = String(u ?? "").trim();
    if (!roh || /[\r\n\0]/.test(roh)) return "";
    try {
      const parsed = new URL(roh);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
      if (parsed.username || parsed.password) return "";
      return parsed.toString();
    } catch {
      return "";
    }
  };

  const anredeZeile = ({ stil = "sie", name = "", anrede = "" } = {}) => {
    const n = String(name ?? "").trim();
    const a = String(anrede ?? "").trim();
    if (stil === "du") return n ? `Hallo ${n},` : "Hallo,";
    if (a && n) return `Guten Tag ${a} ${n},`;
    if (n) return `Guten Tag ${n},`;
    return "Guten Tag,";
  };

  const baueEmailLayout = (params) => {
    erfassteLayoutAufrufe.push(params);
    if (layoutSollWerfen) throw new Error("Layout-Render-Fehler (Test)");
    const {
      vorlageId,
      typ,
      preheader = "",
      anlass = "",
      anrede = "",
      ueberschrift = "",
      absaetze = [],
      infoFelder = [],
      aktion = null,
      hinweis = "",
      interneLoeschNotiz = "",
      gruss = "",
      konfig = {},
    } = params;

    const aktionUrl = aktion && aktion.url ? sichereUrl(aktion.url) : "";
    const felderHtml = infoFelder
      .map((f) => `<tr><td>${escapeHtml(f.label)}</td><td>${escapeHtml(f.wert)}</td></tr>`)
      .join("");
    const absaetzeHtml = absaetze
      .map((p) => `<p style="font-size:16px;color:#302721;">${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
      .join("");
    const aktionHtml = aktionUrl
      ? `<a href="${escapeHtml(aktionUrl)}" style="display:inline-block;min-height:44px;background:#8F412B;color:#FFFBF5;">${escapeHtml(aktion.label)}</a>`
      : "";
    const loeschHtml = interneLoeschNotiz
      ? `<div data-interne-loesch-notiz="1">${escapeHtml(interneLoeschNotiz)}</div>`
      : "";

    const html = [
      "<!doctype html>",
      '<html lang="de"><body style="background:#F0ECE5;color:#302721;">',
      `<span style="display:none;">${escapeHtml(preheader)}</span>`,
      `<table role="presentation" data-vorlage-id="${escapeHtml(vorlageId)}" data-typ="${escapeHtml(typ)}" style="max-width:600px;background:#FFFBF5;">`,
      `<tr><td><img src="cid:centric-logo@centric-dienstplanung.de" alt="${escapeHtml(konfig.marke || "CENTRIC")}"></td></tr>`,
      `<tr><td>${escapeHtml(anlass)}<h1>${escapeHtml(ueberschrift)}</h1><p>${escapeHtml(anrede)}</p>${absaetzeHtml}<table>${felderHtml}</table>${aktionHtml}${hinweis ? `<p>${escapeHtml(hinweis)}</p>` : ""}${loeschHtml}<p>${escapeHtml(gruss).replace(/\n/g, "<br>")}</p></td></tr>`,
      `<tr style="background:#321C16;"><td><a href="${escapeHtml(sichereUrl(konfig.datenschutzUrl))}" style="color:#FFCDAB;">Datenschutz</a></td></tr>`,
      "</table></body></html>",
    ].join("");

    const textZeilen = [
      ueberschrift,
      "",
      anrede,
      "",
      ...absaetze.flatMap((p) => [p, ""]),
      ...infoFelder.map((f) => `${f.label}: ${f.wert}`),
      ...(infoFelder.length ? [""] : []),
      ...(aktionUrl ? [`${aktion.label}: ${aktionUrl}`, ""] : []),
      ...(hinweis ? [hinweis, ""] : []),
      ...(interneLoeschNotiz ? [interneLoeschNotiz, ""] : []),
      gruss,
    ];
    return {
      html,
      text: textZeilen.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
      inlineBilder: [{ cid: "centric-logo@centric-dienstplanung.de", filename: "logo.png" }],
    };
  };

  const sicherRendern = (fn, fallbackText) => {
    try {
      return fn();
    } catch {
      return { html: null, text: fallbackText, inlineBilder: [] };
    }
  };

  return { escapeHtml, sichereUrl, anredeZeile, baueEmailLayout, sicherRendern };
});

import * as W from "../server/lib/email-design/vorlagen-website.mjs";
import * as K from "../server/lib/email-design/vorlagen-konto.mjs";

const HEADER_INJECTION_RE = /[\r\n\0]/;
const ERFUNDENE_RECHTSANGABEN_RE = /\b(GmbH|AG|UG\s*\(haftungsbeschränkt\)|KG|OHG|HRB\s*\d+|HRA\s*\d+|USt-?IdNr\.?|DE\s*\d{9}|Steuernummer)\b/i;
const GESCHLECHTSANREDE_RE = /\b(Sehr geehrter Herr|Sehr geehrte Frau|Lieber Herr|Liebe Frau|Herr\b|Frau\b)/;
const FRIST_EINGANG_RE = /\b(\d+\s*(Werktag|Tag|Stund|Minut)|zwei Werktag|24 Stunden|48 Stunden|binnen|innerhalb von)\b/i;
const VERBOTEN_INTERN_PFAD_RE = /(DATENSCHUTZ-ENTWURF|docs\/legal\/|\.md\b)/i;

const EINGANG_IDS = [
  "kontakt_eingang_kontakt",
  "kontakt_eingang_support",
  "kontakt_eingang_vorfuehrung",
  "kontakt_eingang_testzugang",
  "kontakt_eingang_angebot",
  "kontakt_eingang_datenschutz_avv",
];

beforeEach(() => {
  erfassteLayoutAufrufe.length = 0;
  layoutSollWerfen = false;
});

describe("Website-Vorlagen: Vollständigkeit & Verträge", () => {
  it("enthält exakt die 7 geforderten Website-Vorlagen und lehnt unbekannte IDs fail-closed ab", () => {
    expect(Object.keys(W.WEBSITE_VORLAGEN).sort()).toEqual(["kontakt_intern", ...EINGANG_IDS].sort());
    expect(W.kontaktEingangVorlageId("av")).toBe("kontakt_eingang_datenschutz_avv");
    expect(W.kontaktEingangVorlageId("datenschutz_avv")).toBe("kontakt_eingang_datenschutz_avv");
    expect(W.kontaktEingangVorlageId("unbekannt")).toBeNull();
    expect(() => W.baueWebsiteMail("unbekannt")).toThrow(/Unbekannte Website-Vorlage/);
  });

  it("kontakt_intern: strukturiert alle Felder, kein DATENSCHUTZ-ENTWURF, Löschhinweis nur in interneLoeschNotiz", () => {
    const mail = W.kontaktInternMail({
      anliegen: "vorfuehrung",
      name: "Klara Übel-Muster",
      betrieb: "Sicherheitsbetrieb Ährenhof",
      mail: "klara@example.org",
      tel: "+49 30 123456",
      branche: "Sicherheitsdienst",
      standorte: 12,
      termin: "Dienstag ab 14 Uhr",
      nachricht: "Wir planen für mehrere Standorte.\n\nBitte melden Sie sich für einen Termin.",
    });

    const aufruf = erfassteLayoutAufrufe[0];
    expect(mail.vorlageId).toBe("kontakt_intern");
    expect(aufruf.typ).toBe("intern");
    expect(aufruf.interneLoeschNotiz).toContain("Bitte nach Abschluss des Vorgangs löschen");
    expect(aufruf.hinweis).not.toContain("Bitte nach Abschluss des Vorgangs löschen");
    expect(aufruf.infoFelder.map((f) => f.label)).toEqual([
      "Anliegen", "Name", "Unternehmen", "Antwortadresse", "Telefon", "Branche", "Standorte", "Terminwunsch",
    ]);
    expect(mail.replyTo).toBe("klara@example.org");
    expect(mail.betreff).toBe("Website: Produktvorführung für Sicherheitsbetrieb Ährenhof");
    expect(mail.betreff).not.toMatch(HEADER_INJECTION_RE);
    expect(mail.html).not.toMatch(VERBOTEN_INTERN_PFAD_RE);
    expect(mail.text).not.toMatch(VERBOTEN_INTERN_PFAD_RE);
    expect(mail.html).not.toMatch(ERFUNDENE_RECHTSANGABEN_RE);
    expect(mail.text).not.toMatch(ERFUNDENE_RECHTSANGABEN_RE);
    expect(mail.text).toContain("Klara Übel-Muster");
    expect(mail.text).toContain("Sicherheitsbetrieb Ährenhof");
    expect(mail.text).toContain("klara@example.org");
    expect(mail.text).toContain("+49 30 123456");
    expect(mail.text).toContain("12");
    expect(mail.text).toContain("Dienstag ab 14 Uhr");
    expect(mail.text).toContain("Wir planen für mehrere Standorte.");
    expect(mail.inlineBilder).toHaveLength(1);
    expect(aufruf.from).toBeUndefined();
  });

  it("kontakt_intern: toleriert fehlende optionale Felder und lehnt ungültige replyTo-Adressen ab", () => {
    const mail = W.kontaktInternMail({
      anliegen: "support",
      name: "Maren Probe",
      mail: "maren@example.org\r\nBcc: evil@example.net",
      nachricht: "Kurze Frage zum Zugang.",
      standorte: true,
    });

    expect(mail.replyTo).toBeNull();
    expect(mail.betreff).toBe("Website: Support von Maren Probe");
    expect(mail.betreff).not.toMatch(HEADER_INJECTION_RE);
    expect(mail.text).toContain("Unternehmen: —");
    expect(mail.text).toContain("Telefon: —");
    expect(mail.text).not.toContain("Standorte:");
    expect(mail.text).not.toContain("Terminwunsch:");
    expect(W.kontaktInternMail({ anliegen: "kontakt", name: "Test", mail: "a@b..de" }).replyTo).toBeNull();
  });

  it("kontakt_intern: neutralisiert XSS/HTML-Injection, Bidi-Zeichen und kappt überlange Namen", () => {
    const xss = '<script>void(1)</script><img src=x onerror="steal()">';
    const langerName = "Ü".repeat(180);
    const mail = W.kontaktInternMail({
      anliegen: "kontakt",
      name: `${langerName}${xss}\u202e\r\nSubject: Fake`,
      betrieb: `${xss}`,
      mail: "test@example.org",
      nachricht: `Zeile 1 ${xss}\u0000\u202e\nZeile 2`,
    });

    expect(mail.betreff).not.toMatch(HEADER_INJECTION_RE);
    expect(mail.betreff.length).toBeLessThanOrEqual(240);
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<img src=x");
    expect(mail.html).not.toContain("\u202e");
    expect(mail.text).not.toContain("\u202e");
    expect(mail.html).toContain("&lt;script&gt;void(1)&lt;/script&gt;");
    expect(erfassteLayoutAufrufe[0].infoFelder.find((f) => f.label === "Name").wert.length).toBeLessThanOrEqual(100);
    expect(erfassteLayoutAufrufe[0].preheader).not.toContain(xss);
    expect(erfassteLayoutAufrufe[0].preheader).not.toContain("test@example.org");
  });

  it.each(EINGANG_IDS)(
    "%s: Sie-Ansprache, kein Echo freier Eingaben, keine Fristen, keine Rechts-/Geschlechtsangaben",
    (id) => {
      const geheimerText = "FREITEXT-ECHO-TEST-987654 <img src=x onerror=1>";
      const mail = W.baueWebsiteMail(id, {
        name: "Erika Phishing-Name",
        betrieb: "Geheimbetrieb GmbH",
        mail: "victim@example.org",
        tel: "+49 30 999999",
        branche: "Pflege",
        standorte: 7,
        termin: "SOFORT-LINK https://evil.example",
        nachricht: geheimerText,
      });

      const aufruf = erfassteLayoutAufrufe[0];
      expect(mail.vorlageId).toBe(id);
      expect(aufruf.typ).toBe("extern");
      expect(aufruf.anrede).toBe("Guten Tag,");
      expect(aufruf.interneLoeschNotiz).toBeUndefined();

      for (const ausgabe of [mail.betreff, aufruf.preheader, mail.text, mail.html]) {
        expect(ausgabe).not.toContain("Erika Phishing-Name");
        expect(ausgabe).not.toContain("Geheimbetrieb");
        expect(ausgabe).not.toContain("victim@example.org");
        expect(ausgabe).not.toContain("999999");
        expect(ausgabe).not.toContain("evil.example");
        expect(ausgabe).not.toContain("FREITEXT-ECHO-TEST-987654");
        expect(ausgabe).not.toContain("<script>");
        expect(ausgabe).not.toMatch(FRIST_EINGANG_RE);
        expect(ausgabe).not.toMatch(ERFUNDENE_RECHTSANGABEN_RE);
        expect(ausgabe).not.toMatch(GESCHLECHTSANREDE_RE);
        expect(ausgabe).not.toMatch(VERBOTEN_INTERN_PFAD_RE);
      }
      expect(mail.betreff).not.toMatch(HEADER_INJECTION_RE);
      expect(mail.text).toMatch(/\b(Sie|Ihre|Ihr|Ihnen)\b/);
      expect(mail.html).toContain(aufruf.ueberschrift);
      expect(mail.text).toContain(aufruf.ueberschrift);
    },
  );
});

describe("Konto-Vorlagen: Vollständigkeit, Sicherheit & Äquivalenz", () => {
  const KONTO_IDS = [
    "registrierung",
    "willkommen",
    "mail_bestaetigung",
    "einladung",
    "zugang_einrichtung",
    "kontowiederherstellung",
    "sicherheit_2fa",
    "sicherheit_verlust",
    "sicherheit_einstellung",
  ];

  it("enthält exakt die 9 geforderten Konto-Vorlagen und lehnt unbekannte IDs fail-closed ab", () => {
    expect(Object.keys(K.KONTO_VORLAGEN).sort()).toEqual([...KONTO_IDS].sort());
    expect(() => K.baueKontoMail("unbekannt")).toThrow(/Unbekannte Konto-Vorlage/);
  });

  it("alle 9 Vorlagen: neutral bei unklarem Namen, Sie-Ansprache, keine erfundenen GmbH/HRB/Geschlechtsanreden, kein Geheimnis in Betreff/Preheader", () => {
    const geheimToken = "tok-SUPER-GEHEIM-123456";
    const geheimCode = "AB12-CD34-EF56";
    const musterDaten = {
      registrierung: { link: `https://app.centric-dienstplanung.de/verifizieren#token=${geheimToken}` },
      willkommen: { betrieb: "Öko-Pflege Nord" },
      mail_bestaetigung: { code: geheimCode },
      einladung: { betrieb: "Wachdienst Süd", link: `https://app.centric-dienstplanung.de/einladung#einladung=${geheimToken}` },
      zugang_einrichtung: { betrieb: "Klinik Ost", link: `https://app.centric-dienstplanung.de/einrichten#token=${geheimToken}` },
      kontowiederherstellung: { variante: "anfrage", link: `https://app.centric-dienstplanung.de/zuruecksetzen#token=${geheimToken}` },
      sicherheit_2fa: { ereignis: "gewechselt" },
      sicherheit_verlust: { ereignis: "eroeffnet", fall: "VF-2026-0042" },
      sicherheit_einstellung: { aenderung: "Benachrichtigungsadresse geändert", zeitpunkt: "29.12.2026, 14:30 Uhr" },
    };

    for (const id of KONTO_IDS) {
      erfassteLayoutAufrufe.length = 0;
      const mail = K.baueKontoMail(id, musterDaten[id]);
      const aufruf = erfassteLayoutAufrufe[0];

      expect(mail.vorlageId).toBe(id);
      expect(aufruf.anrede).toBe("Guten Tag,");
      expect(aufruf.textFooterOhneUrls).toBe(true);
      expect(mail.betreff).not.toMatch(HEADER_INJECTION_RE);
      expect(mail.betreff).not.toContain(geheimToken);
      expect(mail.betreff).not.toContain(geheimCode);
      expect(aufruf.preheader).not.toContain(geheimToken);
      expect(aufruf.preheader).not.toContain(geheimCode);
      expect(mail.text).toMatch(/\b(Sie|Ihre|Ihr|Ihnen)\b/);
      expect(mail.text).not.toMatch(/\b(du|dein|deine|deinem|deinen|dir|dich)\b/i);
      expect(mail.text).not.toMatch(ERFUNDENE_RECHTSANGABEN_RE);
      expect(mail.html).not.toMatch(ERFUNDENE_RECHTSANGABEN_RE);
      expect(mail.text).not.toMatch(GESCHLECHTSANREDE_RE);
      expect(mail.html).not.toMatch(GESCHLECHTSANREDE_RE);
      expect(mail.text).not.toMatch(VERBOTEN_INTERN_PFAD_RE);
      expect(mail.html).toContain(aufruf.ueberschrift);
      expect(mail.text).toContain(aufruf.ueberschrift);
    }
  });

  it("mail_bestaetigung spiegelt weder Name noch Betrieb noch Link; Code steht nur im Inhalt, nie in Betreff/Preheader", () => {
    const mail = K.mailBestaetigungMail({
      name: "Geheim Name",
      betrieb: "Geheim Betrieb",
      code: "ZXCV-BNML-1234",
      appUrl: "https://app.centric-dienstplanung.de",
    });
    expect(erfassteLayoutAufrufe[0].anrede).toBe("Guten Tag,");
    expect(erfassteLayoutAufrufe[0].aktion).toBeUndefined();
    expect(erfassteLayoutAufrufe[0].textFooterOhneUrls).toBe(true);
    expect(mail.text).not.toMatch(/https?:\/\//);
    expect(mail.text).not.toContain("Geheim Name");
    expect(mail.text).not.toContain("Geheim Betrieb");
    expect(mail.betreff).not.toContain("ZXCV-BNML-1234");
    expect(erfassteLayoutAufrufe[0].preheader).not.toContain("ZXCV-BNML-1234");
    expect(mail.text).toContain("ZXCV-BNML-1234");
    expect(mail.html).toContain("ZXCV-BNML-1234");
  });

  it("Sicherheits- & Änderungsbenachrichtigungen enthalten niemals einen Link oder Code (auch bei Übergabe)", () => {
    const boeserLink = "https://evil.example/reset#token=abc";
    const faelle = [
      K.kontowiederherstellungMail({ variante: "geaendert", link: boeserLink }),
      K.sicherheit2faMail({ ereignis: "code", link: boeserLink, code: "123456", name: "Privat", betrieb: "Intern" }),
      K.sicherheit2faMail({ ereignis: "eingerichtet", link: boeserLink }),
      K.sicherheit2faMail({ ereignis: "gewechselt", link: boeserLink }),
      K.sicherheitVerlustMail({ ereignis: "eroeffnet", fall: "VF-1", link: boeserLink }),
      K.sicherheitVerlustMail({ ereignis: "eingeloest", fall: "VF-2", link: boeserLink }),
      K.sicherheitVerlustMail({ ereignis: "vertretungsfall", fall: "VF-3", link: boeserLink }),
      K.sicherheitEinstellungMail({ aenderung: "2FA-Policy", link: boeserLink }),
    ];

    for (const [idx, mail] of faelle.entries()) {
      expect(erfassteLayoutAufrufe[idx].aktion).toBeUndefined();
      expect(mail.text).not.toContain("evil.example");
      expect(mail.html).not.toContain("evil.example");
      expect(mail.text).not.toContain("123456");
    }
    expect(faelle[1].text).not.toContain("Privat");
    expect(faelle[1].text).not.toContain("Intern");
  });

  it("blockiert unsichere URL-Schemata (javascript:, data:) fail-closed und escapet XSS in Konto-Feldern", () => {
    const reg = K.registrierungMail({
      name: 'Özgür <script>void(1)</script>\r\nInject: 1',
      link: "javascript:void(1)",
    });
    expect(erfassteLayoutAufrufe[0].aktion).toBeUndefined();
    expect(reg.html).not.toContain("javascript:");
    expect(reg.html).not.toContain("<script>");
    expect(reg.html).toContain("&lt;script&gt;void(1)&lt;/script&gt;");
    expect(reg.betreff).not.toMatch(HEADER_INJECTION_RE);

    const einl = K.einladungMail({
      betrieb: "Ähren & Söhne <img src=x onerror=1>",
      link: "data:text/html,<script>void(1)</script>",
    });
    expect(erfassteLayoutAufrufe[1].aktion).toBeUndefined();
    expect(einl.html).not.toContain("data:text/html");
    expect(einl.html).not.toContain("<img src=x");
    expect(einl.text).toContain("Ähren & Söhne");
  });

  it("fällt bei Layout-Ausnahme sicher auf Plain-Text zurück (sicherRendern)", () => {
    layoutSollWerfen = true;
    const mail = W.kontaktEingangKontaktMail();
    expect(mail.html).toBeNull();
    expect(mail.inlineBilder).toEqual([]);
    expect(mail.text).toContain("Ihre Kontaktanfrage ist eingegangen");
    expect(mail.text).not.toMatch(FRIST_EINGANG_RE);
    expect(mail.text).not.toContain("<");

    const konto = K.kontowiederherstellungMail({
      variante: "anfrage",
      link: "https://app.centric-dienstplanung.de/zuruecksetzen#token=abc",
    });
    expect(konto.html).toBeNull();
    expect(konto.text).toContain("Passwort zurücksetzen");
    expect(konto.text).toContain("https://app.centric-dienstplanung.de/zuruecksetzen#token=abc");
  });

  it("hält Umlaute korrekt und übernimmt optionale Namen nur wenn ausdrücklich übergeben", () => {
    const mail = K.willkommenMail({ name: "Jürgen Maßß-Übler", betrieb: "Pflegedienst Östringen" });
    expect(mail.text).toContain("Guten Tag Jürgen Maßß-Übler,");
    expect(mail.text).toContain("Pflegedienst Östringen");
    expect(mail.html).toContain("Pflegedienst Östringen");
  });

  it("akzeptiert benutzerdefinierte konfig sowohl direkt fn(daten, konfig) als auch als fn(daten, { konfig })", () => {
    const customKonfig = {
      marke: "CENTRIC Test",
      produktName: "CENTRIC Test",
      kontaktMail: "hilfe@beispiel.invalid",
      websiteUrl: "https://web.beispiel.invalid",
      appUrl: "https://app.beispiel.invalid",
      datenschutzUrl: "https://web.beispiel.invalid/datenschutz",
      impressumUrl: "https://web.beispiel.invalid/impressum",
      kontaktUrl: "https://web.beispiel.invalid/kontakt",
      betreiberAngabe: "Testbetreiber (synthetisch)",
      pflichtAngaben: "Pflichtangabe (synthetisch)",
    };

    for (const id of ["kontakt_intern", ...EINGANG_IDS]) {
      for (const opt of [customKonfig, { konfig: customKonfig }]) {
        erfassteLayoutAufrufe.length = 0;
        const mail = W.baueWebsiteMail(id, { name: "Probe", mail: "probe@example.org", nachricht: "Test" }, opt);
        const aufruf = erfassteLayoutAufrufe[0];
        expect(aufruf.konfig, `${id} konfig`).toBe(customKonfig);
        expect(aufruf.konfig.betreiberAngabe).toBe("Testbetreiber (synthetisch)");
        expect(aufruf.konfig.kontaktMail).toBe("hilfe@beispiel.invalid");
        expect(aufruf.konfig.websiteUrl).toBe("https://web.beispiel.invalid");
        expect(aufruf.gruss).toContain("CENTRIC Test");
        if (id !== "kontakt_intern") {
          expect(mail.betreff).toContain("CENTRIC Test");
          expect(aufruf.aktion?.url).toBe("https://web.beispiel.invalid/");
        }
      }
    }

    for (const id of KONTO_IDS) {
      for (const opt of [customKonfig, { konfig: customKonfig }]) {
        erfassteLayoutAufrufe.length = 0;
        const mail = K.baueKontoMail(id, { link: "https://app.beispiel.invalid/aktion", code: "ABCD-EFGH-2345" }, opt);
        const aufruf = erfassteLayoutAufrufe[0];
        expect(aufruf.konfig, `${id} konfig`).toBe(customKonfig);
        expect(aufruf.konfig.betreiberAngabe).toBe("Testbetreiber (synthetisch)");
        expect(aufruf.konfig.kontaktMail).toBe("hilfe@beispiel.invalid");
        expect(aufruf.konfig.websiteUrl).toBe("https://web.beispiel.invalid");
        expect(mail.betreff).toContain("CENTRIC Test");
      }
    }
  });
});
