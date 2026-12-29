/* ==========================================================================
   PRÜFUNG — Crystal 1.5 E-Mail-Design-Kern, CID-Logo & MIME-Transport
   (0 echte Live-Mails, 0 externe Netzaufrufe)
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { LOGO_CID, logoInlineAnhang } from "../server/lib/email-design/logo-cid.mjs";
import { emailKonfig } from "../server/lib/email-design/konfig.mjs";
import {
  CRYSTAL_EMAIL_FARBEN,
  escapeHtml,
  sichereUrl,
  anredeZeile,
  baueEmailLayout,
  sicherRendern,
} from "../server/lib/email-design/layout.mjs";
import {
  baueNachricht,
  base64Umbruch76,
  punktPolsterung,
  validiereMailErweiterungen,
  ANHANG_MIME_ALLOWLIST,
  INLINE_MIME_ALLOWLIST,
} from "../server/lib/post-smtp.mjs";
import { sendeMail } from "../server/lib/post.mjs";

const PNG_MIN = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const FEST = new Date("2026-12-29T12:00:00Z");

describe("email-design/logo-cid", () => {
  it("liefert das originale CENTRIC-PNG als CID-Inline-Anhang mit eigener Buffer-Kopie", () => {
    const a = logoInlineAnhang();
    const b = logoInlineAnhang();
    expect(a.cid).toBe(LOGO_CID);
    expect(LOGO_CID).toBe("centric-logo@centric-dienstplanung.de");
    expect(a.contentType).toBe("image/png");
    expect(a.dateiname).toBe("centric-logo.png");
    expect(Buffer.isBuffer(a.daten)).toBe(true);
    expect(a.daten.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(a.daten.length).toBeGreaterThan(1000);
    // Mutation an der Kopie darf den Cache nicht verändern.
    a.daten[0] = 0x00;
    expect(b.daten[0]).toBe(0x89);
  });

  it("weist fehlenden oder defekten PNG-Pfad fail-closed ab", () => {
    expect(() => logoInlineAnhang({ pfad: "/nicht-vorhanden/logo.png" })).toThrow();
  });
});

describe("email-design/konfig", () => {
  it("enthält keine erfundenen Gesellschafts-, Register- oder Steuerdaten", () => {
    const k = emailKonfig({});
    expect(k.marke).toBe("CENTRIC");
    expect(k.produktName).toBe("CENTRIC Dienstplanung");
    expect(k.kontaktMail).toBe("info@centric-dienstplanung.de");
    expect(k.websiteUrl).toBe("https://centric-dienstplanung.de");
    expect(k.appUrl).toBe("https://app.centric-dienstplanung.de");
    expect(k.datenschutzUrl).toBe("https://centric-dienstplanung.de/datenschutz.html");
    expect(k.impressumUrl).toBe("https://centric-dienstplanung.de/impressum.html");
    expect(k.kontaktUrl).toBe("https://centric-dienstplanung.de/kontakt.html");
    expect(k.betreiberAngabe).toBeNull();
    expect(k.pflichtAngaben).toBeNull();
  });

  it("weist unsichere URL-Schemata und CRLF in Env-Werten ab", () => {
    const k = emailKonfig({
      CENTRIC_WEBSITE_URL: "javascript:alert(1)",
      CENTRIC_BASIS: "https://app.example.org/\r\nBcc: evil@example.org",
      CENTRIC_KONTAKT_MAIL: "info@centric-dienstplanung.de\r\nX-Test: 1",
      CENTRIC_EMAIL_BETREIBER_ANGABE: "  Musterträger Test\r\nZeile 2  ",
      CENTRIC_EMAIL_PFLICHTANGABEN: "  Angabe A  ",
    });
    expect(k.websiteUrl).toBe("https://centric-dienstplanung.de");
    expect(k.appUrl).toBe("https://app.centric-dienstplanung.de");
    expect(k.kontaktMail).toBe("info@centric-dienstplanung.de");
    expect(k.betreiberAngabe).toBe("Musterträger Test\nZeile 2");
    expect(k.pflichtAngaben).toBe("Angabe A");
  });
});

describe("email-design/layout", () => {
  it("escaped HTML gegen XSS und blockt unsichere URLs", () => {
    expect(escapeHtml(`<script>alert("x"&'y')</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;&amp;&#39;y&#39;)&lt;/script&gt;",
    );
    expect(sichereUrl("https://app.centric-dienstplanung.de/pfad?a=1")).toBe("https://app.centric-dienstplanung.de/pfad?a=1");
    expect(sichereUrl("http://localhost:3000")).toBe("http://localhost:3000/");
    expect(sichereUrl("mailto:info@centric-dienstplanung.de")).toBe("mailto:info@centric-dienstplanung.de");
    for (const boese of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "//evil.example/x",
      "https://user:pass@example.org",
      "https://example.org/\r\nInject: 1",
    ]) {
      expect(sichereUrl(boese), boese).toBeNull();
    }
  });

  it("erzeugt neutrale Anreden und erfindet niemals eine Geschlechtsanrede", () => {
    expect(anredeZeile({ stil: "sie" })).toBe("Guten Tag,");
    expect(anredeZeile({ stil: "du" })).toBe("Hallo,");
    expect(anredeZeile({ stil: "sie", name: "Alex Muster" })).toBe("Guten Tag Alex Muster,");
    expect(anredeZeile({ stil: "du", name: "Alex" })).toBe("Hallo Alex,");
    expect(anredeZeile({ stil: "sie", name: "Muster", anrede: "Frau" })).toBe("Guten Tag Frau Muster,");
    expect(anredeZeile({ stil: "sie", name: "Muster", anrede: "unbekannt" })).toBe("Guten Tag Muster,");
    expect(anredeZeile({ stil: "sie" })).not.toMatch(/Herr|Frau/);
  });

  it("rendert Crystal-1.5-Design, Dark-Mode, Outlook-MSO, helle Logo-Kapsel und 0 externe Ressourcen", () => {
    const mail = baueEmailLayout({
      vorlageId: "test-vorlage",
      typ: "extern",
      preheader: "Kurzer Hinweis",
      anlass: "Konto",
      anrede: { stil: "sie" },
      ueberschrift: "Willkommen <script>x</script>",
      absaetze: ["Erster Absatz mit >= 16px Lesbarkeit."],
      infoFelder: [{ label: "Status", wert: "Bereit" }],
      aktion: { label: "Zur Anwendung", url: "https://app.centric-dienstplanung.de" },
      hinweis: "Kein Tracking.",
      interneLoeschNotiz: "GEHEIME INTERNE NOTIZ",
      gruss: "Freundliche Grüße",
    });

    expect(mail.inlineBilder).toHaveLength(1);
    expect(mail.inlineBilder[0].cid).toBe(LOGO_CID);
    expect(mail.html).toContain(`cid:${LOGO_CID}`);
    // Crystal-Farben
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.hintergrund);
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.karte);
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.text);
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.akzent);
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.fussBg);
    expect(mail.html).toContain(CRYSTAL_EMAIL_FARBEN.fussLink);
    // Responsive, >=16px, >=44px Button, MSO, Dark-Mode & helle Kapsel ums Logo
    expect(mail.html).toContain("max-width:600px");
    expect(mail.html).toContain("font-size:16px");
    expect(mail.html).toContain("min-height:44px");
    expect(mail.html).toContain("<!--[if mso]>");
    expect(mail.html).toContain("color-scheme: light dark");
    expect(mail.html).toContain("prefers-color-scheme: dark");
    expect(mail.html).toContain(`bgcolor="${CRYSTAL_EMAIL_FARBEN.karte}"`);
    // XSS escaped, 0 externe Ressourcen / Skripte / Tracker
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(mail.html).not.toMatch(/<img[^>]+src="https?:/i);
    expect(mail.html).not.toMatch(/<link\b/i);
    expect(mail.html).not.toMatch(/fonts\.googleapis|fonts\.gstatic/i);
    // Ohne Env-Werte keine erfundenen Gesellschaftsdaten
    expect(mail.html).not.toMatch(/\b(GmbH|UG|AG|HRB|HRA|USt-IdNr)\b/);
    // interneLoeschNotiz darf bei "extern" NICHT erscheinen
    expect(mail.html).not.toContain("GEHEIME INTERNE NOTIZ");
    expect(mail.text).not.toContain("GEHEIME INTERNE NOTIZ");
  });

  it("zeigt interneLoeschNotiz ausschließlich bei typ intern/betrieb und verbirgt sie bei mitarbeiter/extern", () => {
    for (const typ of ["extern", "mitarbeiter"]) {
      const m = baueEmailLayout({
        typ,
        ueberschrift: "Test",
        absaetze: ["Text"],
        interneLoeschNotiz: "Nach Abschluss löschen.",
        logo: null,
      });
      expect(m.html, typ).not.toContain("Nach Abschluss löschen.");
      expect(m.text, typ).not.toContain("Nach Abschluss löschen.");
    }
    for (const typ of ["intern", "betrieb"]) {
      const m = baueEmailLayout({
        typ,
        ueberschrift: "Test",
        absaetze: ["Text"],
        interneLoeschNotiz: "Nach Abschluss löschen.",
        logo: null,
      });
      expect(m.html, typ).toContain("Interner Löschhinweis:");
      expect(m.html, typ).toContain("Nach Abschluss löschen.");
      expect(m.text, typ).toContain("Interner Löschhinweis: Nach Abschluss löschen.");
    }
  });

  it("unterdrückt gefährliche Aktions-URLs fail-closed und fällt über sicherRendern auf Klartext zurück", () => {
    const m = baueEmailLayout({
      typ: "extern",
      ueberschrift: "Test",
      aktion: { label: "Klick", url: "javascript:alert(1)" },
      logo: null,
    });
    expect(m.html).not.toContain("javascript:");
    expect(m.html).not.toContain("Direktlink:");
    expect(m.text).not.toContain("javascript:");

    const fallback = sicherRendern(() => { throw new Error("boom"); }, "Nur Klartext");
    expect(fallback).toEqual({ html: null, text: "Nur Klartext", inlineBilder: [] });
  });
});

describe("post-smtp & post MIME-Transport", () => {
  it("hält reinen Text-Aufruf exakt auf text/plain; charset=UTF-8 (quoted-printable)", () => {
    const n = baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "Nur Text",
      text: "Hallo Welt\n.Punktzeile",
      jetzt: FEST,
      id: "test-plain-1",
    });
    expect(n.daten).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(n.daten).not.toContain("multipart/");
    expect(n.daten).not.toContain("Reply-To:");
    expect(punktPolsterung(n.daten)).toContain("\r\n..Punktzeile");
  });

  it("baut multipart/alternative für Text + HTML (QP <= 76 Zeichen) ohne CID", () => {
    const langerText = "A".repeat(140);
    const n = baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "HTML Test",
      text: "Klartext",
      html: `<p>${langerText}</p>`,
      replyTo: "antwort@example.org",
      jetzt: FEST,
      id: "test-alt-1",
    });
    expect(n.daten).toContain("Reply-To: antwort@example.org");
    expect(n.daten).toContain("Content-Type: multipart/alternative;\r\n boundary=\"centric-alt-");
    expect(n.daten).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(n.daten).toContain("Content-Type: text/html; charset=UTF-8");
    expect(n.daten).not.toContain("multipart/related");
    expect(n.daten).not.toContain("multipart/mixed");
    for (const zeile of n.daten.split("\r\n")) {
      expect(zeile.length, `Zeile zu lang: ${zeile}`).toBeLessThanOrEqual(76);
    }
  });

  it("baut multipart/alternative -> multipart/related für Text + HTML + CID-Logo", () => {
    const logo = logoInlineAnhang();
    const layout = baueEmailLayout({
      typ: "extern",
      ueberschrift: "CID Test",
      absaetze: ["Hallo"],
      logo,
    });
    const n = baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "CID Test",
      text: layout.text,
      html: layout.html,
      inlineBilder: layout.inlineBilder,
      jetzt: FEST,
      id: "test-rel-1",
    });
    expect(n.daten).toContain("Content-Type: multipart/alternative;\r\n boundary=\"centric-alt-");
    expect(n.daten).toContain("Content-Type: multipart/related;\r\n boundary=\"centric-rel-");
    expect(n.daten).toContain(`Content-ID: <${LOGO_CID}>`);
    expect(n.daten).toContain("Content-Disposition: inline; filename=\"centric-logo.png\"");
    expect(n.daten).toContain("Content-Transfer-Encoding: base64");
    expect(n.daten).not.toContain("multipart/mixed");
    // Base64-Zeilen bleiben <= 76 Zeichen und Punktzeilen werden nach Zusammenbau gepolstert.
    const b64Zeilen = base64Umbruch76(logo.daten).split("\r\n");
    expect(b64Zeilen.every((z) => z.length <= 76)).toBe(true);
  });

  it("baut äußeres multipart/mixed für Anhänge (PDF/XML/ICS) und hält MIME-Allowlist fail-closed", () => {
    expect([...ANHANG_MIME_ALLOWLIST]).toEqual([
      "application/pdf",
      "application/xml",
      "text/xml",
      "text/calendar",
      "image/png",
      "text/plain",
    ]);
    expect([...INLINE_MIME_ALLOWLIST]).toEqual(["image/png"]);
    const n = baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "Rechnung Test",
      text: "Anbei PDF.",
      html: `<p><img src="cid:${LOGO_CID}" alt="CENTRIC">Anbei PDF.</p>`,
      inlineBilder: [{ cid: LOGO_CID, contentType: "image/png", dateiname: "centric-logo.png", daten: PNG_MIN }],
      anhaenge: [
        { contentType: "application/pdf", dateiname: "rechnung.pdf", daten: Buffer.from("%PDF-1.4 test") },
        { contentType: "application/xml", dateiname: "xrechnung.xml", daten: Buffer.from("<Invoice/>") },
      ],
      jetzt: FEST,
      id: "test-mix-1",
    });
    expect(n.daten).toContain("Content-Type: multipart/mixed;\r\n boundary=\"centric-mix-");
    expect(n.daten).toContain("Content-Type: multipart/alternative;\r\n boundary=\"centric-alt-");
    expect(n.daten).toContain("Content-Type: multipart/related;\r\n boundary=\"centric-rel-");
    expect(n.daten).toContain("Content-Disposition: attachment; filename=\"rechnung.pdf\"");
    expect(n.daten).toContain("Content-Disposition: attachment; filename=\"xrechnung.xml\"");

    for (const verboten of ["text/html", "image/svg+xml", "application/x-msdownload", "application/octet-stream"]) {
      expect(() => validiereMailErweiterungen({
        anhaenge: [{ contentType: verboten, dateiname: "x.dat", daten: Buffer.from("x") }],
      }), verboten).toThrow();
    }
    expect(() => validiereMailErweiterungen({
      inlineBilder: [{ cid: "x@y.de", contentType: "image/svg+xml", dateiname: "x.svg", daten: Buffer.from("<svg/>") }],
    })).toThrow();
  });

  it("blockt CRLF/NUL Header-Injection für replyTo, cid, dateiname, contentType, an und betreff", () => {
    const basis = {
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "Test",
      text: "Hallo",
      html: "<p>Hallo</p>",
      jetzt: FEST,
      id: "test-inj-1",
    };
    expect(() => baueNachricht({ ...basis, replyTo: "a@b.org\r\nBcc: evil@example.org" })).toThrow();
    expect(() => baueNachricht({ ...basis, an: "a@b.org\r\nBcc: evil@example.org" })).toThrow();
    expect(() => baueNachricht({ ...basis, betreff: "OK\r\nBcc: evil@example.org" })).toThrow();
    expect(() => baueNachricht({ ...basis, id: "ok\r\nInject: 1" })).toThrow();
    expect(() => baueNachricht({ ...basis, idempotenz: "inv-1\r\nBcc: evil@example.org" })).toThrow();
    const mitIdem = baueNachricht({ ...basis, idempotenz: "mandant-42:person-7:inv-2026:0001" });
    // X-Idempotency-Key ausschließlich als opaker SHA-256-Hash (kein Mandanten-/Personen-Klartext).
    expect(mitIdem.daten).toMatch(/\r\nX-Idempotency-Key: [0-9a-f]{64}\r\n/);
    expect(mitIdem.daten).not.toContain("mandant-42");
    expect(mitIdem.daten).not.toContain("person-7");
    expect(() => baueNachricht({
      ...basis,
      inlineBilder: [{ cid: "a@b.de\r\nX: 1", contentType: "image/png", dateiname: "logo.png", daten: PNG_MIN }],
    })).toThrow();
    expect(() => baueNachricht({
      ...basis,
      anhaenge: [{ contentType: "application/pdf", dateiname: "ok.pdf\r\nX: 1", daten: Buffer.from("%PDF") }],
    })).toThrow();
    expect(() => baueNachricht({
      ...basis,
      anhaenge: [{ contentType: "application/pdf\r\nX: 1", dateiname: "ok.pdf", daten: Buffer.from("%PDF") }],
    })).toThrow();
  });

  it("sendeMail bleibt im Trockenlauf rückwärtskompatibel und weist CRLF-replyTo / verbotene MIME-Typen ab", async () => {
    const ok = await sendeMail("empfaenger@example.org", "Test", "Hallo", {
      html: "<p>Hallo</p>",
      inlineBilder: [logoInlineAnhang()],
      replyTo: "antwort@example.org",
    });
    expect(ok).toMatchObject({ ok: true, trocken: true });

    const badReply = await sendeMail("empfaenger@example.org", "Test", "Hallo", {
      replyTo: "a@b.org\r\nBcc: x@y.org",
    });
    expect(badReply.ok).toBe(false);
    expect(badReply.klasse).toBe("dauerhaft");

    const badMime = await sendeMail("empfaenger@example.org", "Test", "Hallo", {
      anhaenge: [{ contentType: "text/html", dateiname: "evil.html", daten: Buffer.from("<script/>") }],
    });
    expect(badMime.ok).toBe(false);
    expect(badMime.klasse).toBe("dauerhaft");
  });
});
