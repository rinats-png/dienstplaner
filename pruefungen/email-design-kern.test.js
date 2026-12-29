/* ==========================================================================
   PRÜFUNG — Crystal 1.5 E-Mail-Design-Kern, CID-Logo & MIME-Transport
   (0 echte Live-Mails, 0 externe Netzaufrufe)
   ========================================================================== */

import { createHash } from "node:crypto";
import net from "node:net";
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
  sendeSmtp,
  validiereMailErweiterungen,
  ANHANG_MIME_ALLOWLIST,
  INLINE_MIME_ALLOWLIST,
  INLINE_BILD_MAX_BYTES,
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
    expect(escapeHtml("abc\u202Edef\u2066ghi\u2069")).toBe("abcdefghi");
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
    expect(mail.html).toContain(`.c-link { color: ${CRYSTAL_EMAIL_FARBEN.fussLink} !important; }`);
    expect(mail.html).toContain(`class="c-link" href="https://app.centric-dienstplanung.de`);
    expect(mail.html).toContain("overflow-wrap:anywhere");
    expect(mail.html).toContain("@media only screen and (max-width: 360px)");
    expect(mail.html).toContain("table-layout:fixed");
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

    const ohneUrls = baueEmailLayout({
      typ: "mitarbeiter",
      ueberschrift: "Sicherheitshinweis",
      absaetze: ["Kein Link im Klartext."],
      textFooterOhneUrls: true,
      logo: null,
    });
    expect(ohneUrls.text).not.toMatch(/https?:\/\//i);
    expect(ohneUrls.text).toContain("—\nCENTRIC Dienstplanung · info@centric-dienstplanung.de");
    expect(ohneUrls.html).toContain("https://centric-dienstplanung.de/datenschutz.html");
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
    expect(n.daten).toContain("Content-Type: multipart/related;\r\n type=\"text/html\";\r\n boundary=\"centric-rel-");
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
    expect(n.daten).toContain("Content-Type: multipart/related;\r\n type=\"text/html\";\r\n boundary=\"centric-rel-");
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

    // P2-2: inlineBilder ohne gültiges HTML (fehlend / whitespace / NUL) fail-closed abweisen.
    for (const htmlWert of [undefined, "   ", "<p>x\0y</p>"]) {
      const badInline = await sendeMail("empfaenger@example.org", "Test", "Hallo", {
        html: htmlWert,
        inlineBilder: [logoInlineAnhang()],
      });
      expect(badInline.ok).toBe(false);
      expect(badInline.klasse).toBe("dauerhaft");
    }
  });

  it("P2-1/P2-3/P3/W14: kein Doppel-Hashing von X-Idempotency-Key, PNG-Magic-Bytes, Größenlimits, CID- & Pfad-Härtung", async () => {
    const rohKey = "mandant-9:inv-2026:0042";
    const erwartetHash = createHash("sha256").update(`centric-smtp-idempotency-key:${rohKey}`).digest("hex");
    const direkt = baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "Idem Parität",
      text: "Hallo",
      idempotenz: rohKey,
      jetzt: FEST,
      id: "idem-direkt-1",
    });
    expect(direkt.daten).toContain(`X-Idempotency-Key: ${erwartetHash}`);

    // Echter sendeSmtp()-Durchlauf gegen lokalen Fake-Socket: identischer SHA-256 (kein Doppel-Hashing).
    let empfangen = "";
    const fakeSrv = net.createServer((sock) => {
      let inData = false;
      let buf = "";
      sock.write("220 fake.test ESMTP\r\n");
      sock.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        if (inData) {
          const end = buf.indexOf("\r\n.\r\n");
          if (end >= 0) {
            empfangen = buf.slice(0, end);
            buf = buf.slice(end + 5);
            inData = false;
            sock.write("250 OK\r\n");
          }
          return;
        }
        let idx;
        while ((idx = buf.indexOf("\r\n")) >= 0) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (line.startsWith("EHLO")) sock.write("250-fake.test\r\n250 AUTH PLAIN\r\n");
          else if (line.startsWith("AUTH PLAIN")) sock.write("235 OK\r\n");
          else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:")) sock.write("250 OK\r\n");
          else if (line === "DATA") { inData = true; sock.write("354 Go\r\n"); break; }
          else if (line === "QUIT") sock.write("221 Bye\r\n");
        }
      });
    });
    await new Promise((res) => fakeSrv.listen(0, "127.0.0.1", res));
    try {
      const addr = /** @type {import("node:net").AddressInfo} */ (fakeSrv.address());
      const res = await sendeSmtp(
        "empfaenger@example.org",
        "Idem Parität",
        "Hallo",
        { idempotenz: rohKey },
        {
          env: {
            CENTRIC_MAIL_WEG: "smtp",
            CENTRIC_SMTP_HOST: "smtp.beispiel.test",
            CENTRIC_SMTP_PORT: String(addr.port),
            CENTRIC_SMTP_SICHER: "tls",
            CENTRIC_SMTP_BENUTZER: "user",
            CENTRIC_SMTP_PASSWORT: "synth-pass",
            CENTRIC_SMTP_ABSENDER: "CENTRIC <info@centric-dienstplanung.de>",
          },
          verbinden: () => new Promise((ok, nein) => {
            const s = net.connect({ host: "127.0.0.1", port: addr.port });
            s.once("connect", () => ok(s));
            s.once("error", nein);
          }),
          frist: 2000,
        },
      );
      expect(res.ok).toBe(true);
      expect(empfangen).toContain(`X-Idempotency-Key: ${erwartetHash}`);
      expect(empfangen).not.toContain("mandant-9");

      // W14: CR/LF in opt.idempotenz wird in sendeSmtp() fail-closed mit klasse="dauerhaft" abgewiesen.
      const badIdem = await sendeSmtp(
        "empfaenger@example.org",
        "CRLF Idem",
        "Hallo",
        { idempotenz: "k1\r\nBcc: evil@example.org" },
        {
          env: {
            CENTRIC_MAIL_WEG: "smtp",
            CENTRIC_SMTP_HOST: "smtp.beispiel.test",
            CENTRIC_SMTP_PORT: String(addr.port),
            CENTRIC_SMTP_SICHER: "tls",
            CENTRIC_SMTP_BENUTZER: "user",
            CENTRIC_SMTP_PASSWORT: "synth-pass",
            CENTRIC_SMTP_ABSENDER: "CENTRIC <info@centric-dienstplanung.de>",
          },
          verbinden: () => { throw new Error("Darf keine Verbindung öffnen"); },
          frist: 2000,
        },
      );
      expect(badIdem).toMatchObject({ ok: false, klasse: "dauerhaft" });
    } finally {
      await new Promise((res) => fakeSrv.close(res));
    }

    // P2-3: PNG-Magic-Bytes, 256 KB Einzelkappe für Inline-Bilder, 15 MB Gesamtkappe.
    expect(() => validiereMailErweiterungen({
      inlineBilder: [{ cid: "logo@centric-dienstplanung.de", contentType: "image/png", dateiname: "fake.png", daten: Buffer.alloc(64, 0x41) }],
    })).toThrow(/PNG-Signatur/);
    const pngZuGross = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(INLINE_BILD_MAX_BYTES)]);
    expect(() => validiereMailErweiterungen({
      inlineBilder: [{ cid: "logo@centric-dienstplanung.de", contentType: "image/png", dateiname: "big.png", daten: pngZuGross }],
    })).toThrow(/Größe/);
    expect(() => validiereMailErweiterungen({
      anhaenge: [
        { contentType: "application/pdf", dateiname: "a.pdf", daten: Buffer.alloc(8 * 1024 * 1024, 0x25) },
        { contentType: "application/pdf", dateiname: "b.pdf", daten: Buffer.alloc(8 * 1024 * 1024, 0x25) },
      ],
    })).toThrow(/15 MB/);

    // P3 + W14: CID-Regex (@.. / Einzellabel), case-insensitive CID-Duplikate, ".." im Dateinamen, Whitespace-HTML.
    for (const badCid of ["logo@..bad", "logo@bad..de", "logo@localhost", "logo@-bad.de"]) {
      expect(() => validiereMailErweiterungen({
        inlineBilder: [{ cid: badCid, contentType: "image/png", dateiname: "logo.png", daten: PNG_MIN }],
      }), badCid).toThrow();
    }
    expect(() => validiereMailErweiterungen({
      inlineBilder: [
        { cid: "Logo@centric-dienstplanung.de", contentType: "image/png", dateiname: "a.png", daten: PNG_MIN },
        { cid: "logo@centric-dienstplanung.de", contentType: "image/png", dateiname: "b.png", daten: PNG_MIN },
      ],
    })).toThrow(/Doppelte/);
    expect(() => validiereMailErweiterungen({
      anhaenge: [{ contentType: "application/pdf", dateiname: "a..b.pdf", daten: Buffer.from("%PDF") }],
    })).toThrow();
    expect(() => baueNachricht({
      von: "CENTRIC <info@centric-dienstplanung.de>",
      an: "empfaenger@example.org",
      betreff: "WS",
      text: "Hallo",
      html: "   \n\t  ",
      inlineBilder: [{ cid: LOGO_CID, contentType: "image/png", dateiname: "logo.png", daten: PNG_MIN }],
      jetzt: FEST,
      id: "ws-html-1",
    })).toThrow(/inlineBilder erfordern einen HTML-Inhalt/);
  });
});
