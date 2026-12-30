/* ==========================================================================
   Geführte 2FA-Einrichtung (Nr. 47): Inhalte, Hilfen und Bausteine

   Ohne Browser: reine Funktionen (src/lib/faktor-assistent.js) mit fester Uhr und Attrappe von fetch, die Bausteine
   (src/komponenten/faktor-assistent.jsx) als statisches Markup, die Verdrahtung in konto.jsx und betreiber-2fa.jsx im
   Quelltext. Die Schritte im Browser (Klicks, Kopieren, Speichern) prüft e2e/faktor-assistent-1112.spec.mjs.
   Es kommen nur erfundene Werte vor (Beispielschlüssel aus dem Alphabet, Beispielcodes ohne Bezug zu einem Konto).
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SCHRITT, STELLEN, FENSTER, otpauthAdresse } from "../server/lib/zweifaktor.mjs";
import { darfVergeben } from "../server/lib/rollenvergabe.mjs";

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const F = { bg: "#fff", text: "#111", dim: "#555", line: "#ccc", lineStark: "#999", accent: "#06c", aufAkzent: "#fff", danger: "#a00" };
/** Erfundener Schlüssel (Base32-Alphabet) und erfundene Wiederherstellungscodes. */
const SCHLUESSEL = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CODES = ["ABCD2345EFGH6789", "JKLM2345NPQR6789"];

let L, B;
beforeAll(async () => {
  L = await import("../src/lib/faktor-assistent.js");
  B = await import("../src/komponenten/faktor-assistent.jsx");
});

describe("Verfahren stimmt mit dem Server überein (kein zweites Verfahren)", () => {
  it("sechs Stellen, 30 Sekunden, ein Schritt Toleranz; die otpauth-Adresse trägt genau diese Werte", () => {
    expect([L.TOTP.stellen, L.TOTP.schrittSekunden]).toEqual([STELLEN, SCHRITT]);
    expect(L.UHR_TOLERANZ_SEKUNDEN).toBe(SCHRITT * FENSTER);
    const a = otpauthAdresse(SCHLUESSEL, "konto@example.org");
    expect(a).toContain(`digits=${L.TOTP.stellen}`);
    expect(a).toContain(`period=${L.TOTP.schrittSekunden}`);
    expect(a).toContain(`algorithm=${L.TOTP.algorithmus}`);
    expect(L.einrichtungsAdresseGueltig(a)).toBe(true);
  });
  it("einrichtungsAdresseGueltig lässt nur otpauth-totp mit Schlüssel zu", () => {
    for (const s of ["", null, undefined, 5, "https://x.example/totp", "otpauth://hotp/X?secret=ABC", "otpauth://totp/X?issuer=Y",
      "javascript:alert(1)", "otpauth://totp/X Y?secret=ABC"]) expect(L.einrichtungsAdresseGueltig(s), String(s)).toBe(false);
    expect(L.einrichtungsAdresseGueltig("otpauth://totp/CENTRIC:a?secret=ABC234&issuer=CENTRIC")).toBe(true);
  });
  it("die Adresse passt für übliche Konten in einen QR-Code; zu lange Adressen fallen auf den Schlüssel zurück", async () => {
    const { qrSvgPfad } = await import("../src/lib/qr.js");
    expect(qrSvgPfad(otpauthAdresse(SCHLUESSEL, "ein.langer.name@beispiel-betrieb.example"))).not.toBeNull();
    expect(qrSvgPfad(otpauthAdresse(SCHLUESSEL, `${"a".repeat(240)}@x.example`))).toBeNull();
  });
});

describe("Authenticator-Apps: nur Belegtes, nur offizielle Bezugsquellen", () => {
  it("genau Google, Microsoft und 2FAS; https; nur Google Play, App Store und die Herstellerseite von 2FAS", () => {
    expect(L.APPS.map((a) => a.id)).toEqual(["google", "microsoft", "2fas"]);
    const ok = { "play.google.com": /^\/store\/apps\/details\?id=[\w.]+$/, "apps.apple.com": /^\/app\/[\w-]+\/id\d+$/, "2fas.com": /^\/$/ };
    for (const a of L.APPS) for (const u of [a.android, a.ios, a.seite].filter(Boolean)) {
      const x = new URL(u);
      expect(x.protocol, u).toBe("https:");
      expect(ok[x.hostname], u).toBeInstanceOf(RegExp);
      expect(ok[x.hostname].test(x.pathname + x.search), u).toBe(true);
    }
    expect(L.APPS[0].android).toContain("com.google.android.apps.authenticator2");
    expect(L.APPS[1].ios).toContain("id983156458");
    expect(L.APPS[2].android).toContain("id=com.twofasapp");
  });
  it("keine Behauptung ohne Beleg: kein „sicherste“, „beste“, „empfohlen“, keine Preisangabe außer „kostenlos“", () => {
    const text = JSON.stringify([L.APPS, L.WARUM, L.APP_ALLGEMEIN]);
    expect(text).not.toMatch(/sicherste|beste |empfohlen|Testsieger|garantiert/i);
    expect(text).not.toMatch(/\d+\s?(€|EUR|Euro)/);
  });
  it("der Hinweis zu Google Authenticator nennt die Synchronisierung statt sie zu verschweigen", () => {
    expect(L.APPS[0].hinweis).toMatch(/Google-Konto/);
  });
});

describe("Uhrzeit: Abweichung gegen die Serverzeit (feste Uhr)", () => {
  const SERVER = "Fri, 11 Dec 2026 12:00:00 GMT";
  const t0 = Date.parse(SERVER);
  it("Abweichung = Gerät minus Server, gerundet; unlesbare Werte ergeben null", () => {
    expect(L.uhrAbweichungSekunden(SERVER, t0)).toBe(0);
    expect(L.uhrAbweichungSekunden(SERVER, t0 + 95_000)).toBe(95);
    expect(L.uhrAbweichungSekunden(SERVER, t0 - 61_400)).toBe(-61);
    for (const k of [null, undefined, "", "gestern", 5]) expect(L.uhrAbweichungSekunden(k, t0)).toBeNull();
    expect(L.uhrAbweichungSekunden(SERVER, NaN)).toBeNull();
  });
  it("Befund: bis 20 Sekunden in Ordnung, darüber Abweichung, ohne Wert unklar", () => {
    expect(L.uhrBefund(0)).toBe("ok");
    expect(L.uhrBefund(-20)).toBe("ok");
    expect(L.uhrBefund(21)).toBe("abweichung");
    expect(L.uhrBefund(-300)).toBe("abweichung");
    expect(L.uhrBefund(null)).toBe("unklar");
    expect(L.uhrBefund(NaN)).toBe("unklar");
  });
  it("Text nennt Richtung und Größe; ab zwei Minuten in Minuten", () => {
    expect(L.uhrText("abweichung", 45)).toMatch(/45 Sekunden vor/);
    expect(L.uhrText("abweichung", -300)).toMatch(/etwa 5 Minuten nach/);
    expect(L.uhrText("ok", 1)).toMatch(/richtig/);
    expect(L.uhrText("unklar", null)).toMatch(/nicht prüfen/);
  });
  it("uhrPruefen fragt GET /api/account/sitzung ohne Inhalt und wertet nur den Kopf Date aus", async () => {
    const aufrufe = [];
    let tick = t0 + 90_000;
    const f = async (url, o) => { aufrufe.push([url, o]); return { headers: { get: (k) => (k === "date" ? SERVER : null) } }; };
    const r = await L.uhrPruefen({ f, jetzt: () => tick });
    expect(r).toEqual({ befund: "abweichung", sekunden: 90 });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0][0]).toBe("/api/account/sitzung");
    expect(aufrufe[0][1]).toMatchObject({ method: "GET", credentials: "omit", cache: "no-store" });
    expect(aufrufe[0][1].body).toBeUndefined();
  });
  it("Laufzeit der Anfrage verfälscht nicht: Mittelwert aus Anfang und Ende", async () => {
    const zeiten = [t0, t0 + 2000];
    const f = async () => ({ headers: { get: () => SERVER } });
    const r = await L.uhrPruefen({ f, jetzt: () => zeiten.shift() });
    expect(r.sekunden).toBe(1);
    expect(r.befund).toBe("ok");
  });
  it("ohne Netz, ohne Kopf oder ohne fetch: unklar, nie ein Fehler", async () => {
    expect(await L.uhrPruefen({ f: async () => { throw new Error("offline"); }, jetzt: () => t0 })).toEqual({ befund: "unklar", sekunden: null });
    expect(await L.uhrPruefen({ f: async () => ({ headers: { get: () => null } }), jetzt: () => t0 })).toEqual({ befund: "unklar", sekunden: null });
    expect(await L.uhrPruefen({ f: async () => ({}), jetzt: () => t0 })).toEqual({ befund: "unklar", sekunden: null });
  });
});

describe("Fehlerhilfen", () => {
  it("fehlerArt unterscheidet kein Fehler, Netz, Warten, abgelaufen, falscher Code, sonst — aus Status, Kennzeichen oder Text", () => {
    expect(L.fehlerArt(null)).toBe("keiner");
    expect(L.fehlerArt("")).toBe("keiner");
    expect(L.fehlerArt({ status: 0, message: "Keine Verbindung zum Server." })).toBe("netz");
    expect(L.fehlerArt("Keine Verbindung zum Server. Bitte prüfe die Verbindung und versuche es erneut.")).toBe("netz");
    expect(L.fehlerArt({ status: 429, message: "x" })).toBe("warten");
    expect(L.fehlerArt("Zu viele Versuche. Bitte warte einen Moment und versuche es dann erneut.")).toBe("warten");
    expect(L.fehlerArt({ status: 401, zweifaktor: "falsch", message: "Der Code stimmt nicht." })).toBe("falsch");
    expect(L.fehlerArt("Der Code stimmt nicht.")).toBe("falsch");
    expect(L.fehlerArt("Die Einrichtung ist abgelaufen.")).toBe("abgelaufen");
    expect(L.fehlerArt({ status: 500, message: "Das hat nicht geklappt." })).toBe("sonst");
  });
  it("jede Art hat einen Kopfsatz; die Hilfen nennen Zeitschritt, Uhr und Schlüsselalphabet", () => {
    for (const a of ["netz", "warten", "falsch", "abgelaufen", "sonst"]) expect(L.FEHLER_KOPF[a], a).toMatch(/\S{10}/);
    const t = L.CODE_HILFEN.join(" ");
    expect(t).toMatch(/30 Sekunden/);
    expect(t).toMatch(/Uhr/);
    expect(t).toMatch(/A bis Z und Ziffern 2 bis 7/);
    expect(t).toMatch(/O und 0 sowie I und 1/);
    expect(t).not.toMatch(/O mit 2/);
  });
  it("die Uhrhilfe verspricht keine Zeitkorrektur im Google Authenticator und belegt die Aussage mit der Google-Hilfe", () => {
    expect(L.UHR_HILFE.join(" ")).toMatch(/laut Google-Hilfe ab Version 7\.0/);
    expect(L.UHR_HILFE.join(" ")).toMatch(/Ältere Fassungen/);
    expect(L.UHR_HILFE.join(" ")).not.toMatch(/gibt es dort nicht mehr/);
  });
});

describe("Wiederherstellungscodes: Datei und Verwahrung", () => {
  it("Datei nennt Codes und Warnung, aber weder Konto noch Schlüssel; der Dateiname ist neutral", () => {
    const d = L.codesDatei(CODES);
    for (const c of CODES) expect(d).toContain(c);
    expect(d).toMatch(/genau einmal/);
    expect(d).toMatch(/nicht auf dem Smartphone/);
    expect(d).not.toMatch(/@|otpauth|secret/i);
    expect(L.codesDateiname()).toBe("centric-wiederherstellungscodes.txt");
  });
  it("die Verwahrung rät von Screenshot und Weitergabe ab und nennt Passwortverwalter und Ausdruck", () => {
    const t = [L.VERWAHRUNG.wofuer, ...L.VERWAHRUNG.ablegen].join(" ");
    expect(t).toMatch(/Screenshot/);
    expect(t).toMatch(/Passwortverwalter/);
    expect(t).toMatch(/ausgedruckt/);
    expect(t).toMatch(/nicht noch einmal anzeigen/);
    expect(t).toMatch(/niemandem/);
  });
  it("Gruppen zum Abtippen: Viererblöcke", () => {
    expect(L.geheimnisGruppen("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
    expect(L.geheimnisGruppen(null)).toBe("");
  });
});

describe("Verlust, Wechsel, Anmeldung: je Art, nur vorhandene Wege", () => {
  it("jede Art hat Sätze für Anmeldung, Wechsel und Verlust", () => {
    for (const a of L.ARTEN) {
      expect(L.ANMELDUNG[a].length, a).toBeGreaterThan(0);
      expect(L.WECHSEL[a], a).toMatch(/\S{10}/);
      expect(L.VERLUST[a].length, a).toBeGreaterThan(0);
    }
  });
  it("kein Satz verspricht eine Wiederherstellung über das Netz, die es nicht gibt; der Schalter wird nicht genannt", () => {
    const alle = JSON.stringify([L.ANMELDUNG, L.WECHSEL, L.VERLUST, L.WARUM]);
    expect(alle).not.toMatch(/CENTRIC_KONTOWIEDERHERSTELLUNG/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/offline/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/nicht über das Netz|über das Netz gibt es dafür nicht/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/Wiederherstellungscodes/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/ohne zweite Person/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/optional.*WR-4/i);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/kein Solo-Reset/);
    expect(L.VERLUST.betreiber.join(" ")).toMatch(/hinterlegter Vertrauensperson/);
    expect(L.VERLUST.betreiber.join(" ")).not.toMatch(/CENTRIC_BETREIBER_WR4_FREIGABE/);
    expect(L.VERLUST.verwalter.join(" ")).toMatch(/Wiederherstellungscodes/);
    expect(L.VERLUST.verwalter.join(" ")).toMatch(/Verwalterschlüssel offline/);
    expect(L.VERLUST.verwalter.join(" ")).not.toContain("betreiber-2fa-zuruecksetzen");
    expect(L.VERLUST.konto.join(" ")).toMatch(/außerhalb der Anwendung/);
    expect(L.VERLUST.zugang.join(" ")).toMatch(/freigeschaltet/);
  });
  it("für Konten gilt: ein Wiederherstellungscode ersetzt keinen Gerätewechsel (der Server verlangt dafür den Code aus der App)", () => {
    expect(L.VERLUST.konto.join(" ")).toMatch(/ersetzt aber keinen Gerätewechsel/);
  });
  it("das Konto-Wechselverfahren nennt Passwort und Code vom alten Gerät", () => {
    expect(L.WECHSEL.konto).toMatch(/Passwort/);
    expect(L.WECHSEL.konto).toMatch(/alten Gerät/);
  });
  it("Zugangscode: Den Zugang einer Leitung vergibt nur der Betreiber, nicht die Leitung (rollenvergabe.mjs)", () => {
    expect(darfVergeben("leitung", "leitung").ok).toBe(false);
    for (const t of [L.WECHSEL.zugang, L.VERLUST.zugang.join(" ")]) expect(t).toMatch(/Zugang einer Leitung vergibt nur der Betreiber/);
  });
  it("keine Pflicht für gewöhnliche Mitarbeiter: der Begründungstext sagt es ausdrücklich", () => {
    expect(L.WARUM.join(" ")).toMatch(/Mitarbeiter-Zugänge brauchen keine zusätzliche App/);
  });
});

describe("Bausteine als Markup", () => {
  const html = (k, p) => renderToStaticMarkup(h(B[k], { F, ...p }));

  it("Fortschrittsleiste: vier Schritte, unbekannter Schritt zeigt nichts", () => {
    expect(html("FaktorSchrittleiste", { schritt: "vorbereiten" })).toContain("Schritt 1 von 4");
    expect(html("FaktorSchrittleiste", { schritt: "codes" })).toContain("Schritt 3 von 4");
    expect(html("FaktorSchrittleiste", { schritt: "unbekannt" })).toBe("");
  });

  it("Einführung: Begründung, drei Apps mit Play-Store- und App-Store-Verweis, neues Fenster ohne Referrer", () => {
    const m = html("FaktorEinfuehrung", {});
    expect(m).toContain("Warum ein zweiter Faktor?");
    expect(m).toContain("Welche App brauche ich?");
    for (const a of L.APPS) {
      expect(m).toContain(`data-faktor-app="${a.id}"`);
      expect(m).toContain(a.name);
      expect(m).toContain(a.android.replace(/&/g, "&amp;"));
      expect(m).toContain(a.ios);
    }
    expect((m.match(/rel="noopener noreferrer"/g) || []).length).toBe(7);
    expect(m).toContain("Stand der Prüfung: 11.12.2026");
  });

  it("Schlüssel: QR-Code als SVG, Weg für dasselbe Smartphone, Kopierknopf, Schlüssel in Vierergruppen genau einmal als Text", () => {
    const a = otpauthAdresse(SCHLUESSEL, "konto@example.org");
    const m = html("FaktorSchluessel", { geheimnis: SCHLUESSEL, otpauth: a });
    expect(m).toContain("data-faktor-qr");
    expect(m).toContain("<svg");
    expect(m).toContain('role="img"');
    expect(m).toContain("Weg 1");
    expect(m).toContain("Weg 2");
    expect(m).toContain("data-faktor-gleiches-geraet");
    expect(m).toContain("data-faktor-kopieren");
    expect(m).toContain("data-faktor-in-app");
    expect(m).toContain(`href="${a.replace(/&/g, "&amp;")}"`);
    expect(m).toContain("ABCD EFGH IJKL MNOP");
    expect((m.match(/ABCD EFGH/g) || []).length).toBe(1);
    expect(m).toContain('data-konto-geheimnis=""');   // Kennzeichen für bestehende Prüfungen
    // Der Schlüssel steht weder im Klartext ohne Gruppen noch im alt-Text des Bildes.
    expect(m).not.toContain("aria-label=\"" + SCHLUESSEL);
  });

  it("Schlüssel ohne gültige Adresse: kein QR-Code, kein Verweis in die App, aber Schlüssel und Kopierknopf", () => {
    const m = html("FaktorSchluessel", { geheimnis: SCHLUESSEL, otpauth: "https://böse.example/?secret=ABC" });
    expect(m).not.toContain("data-faktor-qr=");
    expect(m).not.toContain("data-faktor-in-app");
    expect(m).toContain("data-faktor-qr-fehlt");
    expect(m).toContain("data-faktor-kopieren");
    expect(m).toContain("ABCD EFGH");
  });

  it("Schlüssel mit eigenem Kennzeichen (Gerätewechsel)", () => {
    const m = html("FaktorSchluessel", { geheimnis: SCHLUESSEL, otpauth: otpauthAdresse(SCHLUESSEL, "k@example.org"),
      attrGeheimnis: { "data-konto-wechsel-geheimnis": "" } });
    expect(m).toContain("data-konto-wechsel-geheimnis");
    expect(m).not.toContain('data-konto-geheimnis=""');
  });

  it("Codehilfe: ohne Fehler eingeklappt, bei falschem Code aufgeklappt mit Liste, bei Netzfehler ohne die Liste", () => {
    const zu = html("FaktorCodeHilfe", {});
    expect(zu).toContain('data-faktor-code-hilfe="keiner"');
    expect(zu).not.toMatch(/<details open/);
    const falsch = html("FaktorCodeHilfe", { fehler: "Der Code stimmt nicht." });
    expect(falsch).toContain('data-faktor-code-hilfe="falsch"');
    expect(falsch).toMatch(/<details open/);
    expect(falsch).toContain(L.FEHLER_KOPF.falsch);
    expect(falsch).toContain("Warte auf den nächsten Code");
    expect(falsch).toContain("data-faktor-uhr-pruefen");
    const netz = html("FaktorCodeHilfe", { fehler: { status: 0, message: "Keine Verbindung zum Server." } });
    expect(netz).toContain(L.FEHLER_KOPF.netz);
    expect(netz).not.toContain("Warte auf den nächsten Code");
  });

  it("Uhrhilfe: Prüfknopf und Einstellungshinweise", () => {
    const m = html("FaktorUhrHilfe", { offen: true });
    expect(m).toContain("data-faktor-uhr-pruefen");
    expect(m).toContain("Datum und Uhrzeit automatisch");
    expect(m).toMatch(/<details open="" data-faktor-uhr/);
  });

  it("Wiederherstellungscodes: Codes, Speichern, Kopieren, Verwahrung und Bestätigungsfeld", () => {
    const m = html("FaktorCodesVerwahren", { codes: CODES, abgelegt: false, setAbgelegt: () => {}, attrCodes: { "data-konto-wiederherstellung": "" } });
    for (const c of CODES) expect(m).toContain(`<span>${c}</span>`);
    expect(m).toContain("data-konto-wiederherstellung");
    expect(m).toContain("data-faktor-codes-datei");
    expect(m).toContain("data-faktor-codes-kopieren");
    expect(m).toContain("data-faktor-verwahrung");
    expect(m).toContain("Ich habe die Wiederherstellungscodes sicher abgelegt.");
    expect(m).not.toContain("checked");
    expect(html("FaktorCodesVerwahren", { codes: CODES, abgelegt: true, setAbgelegt: () => {} })).toContain("checked");
  });

  it("ohne Codes keine Knöpfe zum Speichern", () => {
    const m = html("FaktorCodesVerwahren", { codes: [], abgelegt: false, setAbgelegt: () => {} });
    expect(m).not.toContain("data-faktor-codes-datei");
  });

  for (const art of ["konto", "zugang", "betreiber", "verwalter"]) it(`Abschluss (${art}): Erfolg, künftige Anmeldung, Smartphonewechsel, Verlust mit Hilfeadresse`, () => {
    const m = html("FaktorNachEinrichtung", { art, hilfeMail: "hilfe@beispiel.example" });
    expect(m).toContain(`data-faktor-nachher="${art}"`);
    expect(m).toContain("data-faktor-erfolg");
    expect(m).toContain("So meldest du dich künftig an");
    expect(m).toContain("Neues Smartphone");
    expect(m).toContain("Smartphone verloren oder kaputt");
    expect(m).toContain(L.WECHSEL[art]);
    expect(m).toContain('href="mailto:hilfe@beispiel.example"');
    expect(m).toContain(L.VERLUST.schluss);
  });

  it("Abschluss: eigener Erfolgstext, oder gar keiner", () => {
    expect(html("FaktorNachEinrichtung", { art: "konto", erfolg: "Das neue Gerät gilt." })).toContain("Das neue Gerät gilt.");
    expect(html("FaktorNachEinrichtung", { art: "konto", ohneErfolg: true })).not.toContain("data-faktor-erfolg");
  });

  it("eine unbekannte Art fällt auf das Konto zurück, nie auf undefiniert", () => {
    expect(html("FaktorNachEinrichtung", { art: "gibt-es-nicht" })).toContain('data-faktor-nachher="konto"');
  });
});

describe("Schmale Fenster (WCAG 1.4.10): keine festen Breiten in den Bausteinen", () => {
  const quelle = lies("src/komponenten/faktor-assistent.jsx");
  const html = (k, p) => renderToStaticMarkup(h(B[k], { F, ...p }));

  it("das Raster der Wiederherstellungscodes hat keine festen Spalten, bricht um und lässt lange Werte umbrechen", () => {
    expect(B.CODES_RASTER.gridTemplateColumns).toMatch(/^repeat\(auto-fill, minmax\(min\(100%, [\d.]+rem\), 1fr\)\)$/);
    expect(B.CODES_RASTER.minWidth).toBe(0);
    expect(B.CODES_RASTER.overflowWrap).toBe("anywhere");
    const m = html("FaktorCodesVerwahren", { codes: CODES, abgelegt: false, setAbgelegt: () => {} });
    expect(m).toContain("repeat(auto-fill, minmax(min(100%, 9.5rem), 1fr))");
    expect(m).not.toContain("max-content");
  });

  it("jede Spalte fasst einen Code ohne Umbruch: mindestens 16 Zeichen in Monospace bei 13,5 px (etwa 0,6 em je Zeichen)", () => {
    const rem = Number(/min\(100%, ([\d.]+)rem\)/.exec(B.CODES_RASTER.gridTemplateColumns)[1]);
    expect(rem * 16).toBeGreaterThanOrEqual(16 * 0.6 * 13.5 + 8);
  });

  it("keine festen Breiten außer dem QR-Bild (200, mit maxWidth 100 % und automatischer Höhe); kein max-content, kein nowrap", () => {
    const q = quelle.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(/max-content|nowrap|minWidth:\s*[1-9]|[^a-zA-Z]width:\s*\d/.test(q)).toBe(false);
    expect([...q.matchAll(/\bwidth=\{(\d+)\}/g)].map((m) => m[1])).toEqual(["200"]);
    expect(q).toContain('style={{ maxWidth: "100%", height: "auto" }}');
    expect(q).toContain("maxWidth: \"100%\", boxSizing: \"border-box\"");
  });

  it("die Wurzeln der Bausteine mit langem Text lassen sich schmal machen (minWidth 0, Umbruch überall)", () => {
    const a = otpauthAdresse(SCHLUESSEL, "konto@example.org");
    for (const m of [html("FaktorSchluessel", { geheimnis: SCHLUESSEL, otpauth: a }), html("FaktorNachEinrichtung", { art: "konto" }),
      html("FaktorCodesVerwahren", { codes: CODES, abgelegt: false, setAbgelegt: () => {} })])
      expect(m).toMatch(/min-width:0/);
    expect(html("FaktorSchluessel", { geheimnis: SCHLUESSEL, otpauth: a })).toContain("overflow-wrap:anywhere");
    expect(html("FaktorNachEinrichtung", { art: "konto" })).toContain("overflow-wrap:anywhere");
    expect(html("FaktorEinfuehrung", {})).toContain("overflow-wrap:anywhere");
  });

  it("die Codes der Konto-Ansicht „Neue Wiederherstellungscodes“ nutzen denselben Baustein und dasselbe Raster", () => {
    const wh = lies("src/konto.jsx").slice(lies("src/konto.jsx").indexOf("export function WiederherstellungNeu"));
    expect(wh).toContain("<FaktorCodesVerwahren");
    expect(wh).toContain('attrCodes={{ "data-konto-wh-neu-codes": "" }}');
    expect(quelle).toContain("...MONO, ...CODES_RASTER");
    expect(lies("src/konto.jsx")).not.toContain("max-content");
  });
});

describe("Verdrahtung in den vorhandenen Abläufen", () => {
  const konto = lies("src/konto.jsx");
  const zf = lies("src/betreiber-2fa.jsx");

  it("Konto: Einrichtung und Gerätewechsel nutzen die Bausteine; die Schritte laufen bis zum Abschluss", () => {
    const einr = konto.slice(konto.indexOf("export function FaktorEinrichten"), konto.indexOf("function OhneErsteinrichtungscode"));
    for (const b of ["<FaktorEinfuehrung", "<FaktorSchrittleiste", "<FaktorSchluessel", "<FaktorCodeHilfe", "<FaktorCodesVerwahren", "<FaktorNachEinrichtung"])
      expect(einr, b).toContain(b);
    expect(einr).toContain('setSchritt("fertig")');
    expect(einr).toContain('art="konto"');
    const wechsel = konto.slice(konto.indexOf("export function GeraetWechseln"), konto.indexOf("export function WiederherstellungNeu"));
    for (const b of ["<FaktorSchrittleiste", "<FaktorSchluessel", "<FaktorCodeHilfe", "<FaktorCodesVerwahren", "<FaktorNachEinrichtung"])
      expect(wechsel, b).toContain(b);
    expect(wechsel).toContain('setSchritt("fertig")');
  });

  it("Konto: nach der Bestätigung gehen die Codes erst nach dem Haken weg (setCodes([]) nur im Weiter-Knopf), nie in Adresse oder Speicher", () => {
    // Genau zwei Stellen (je Komponente eine); das Verhalten prüft pruefungen/faktor-assistent-ablauf.test.js.
    expect(konto.split('disabled={!abgelegt} onClick={() => { setCodes([]); setSchritt("fertig"); }}').length - 1).toBe(2);
    const neu = [konto, zf, lies("src/komponenten/faktor-assistent.jsx"), lies("src/lib/faktor-assistent.js"), lies("src/lib/qr.js")].join("\n");
    expect(neu).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|console\.(log|info|debug|warn|error)/);
  });

  it("Konto-Anmeldung: Codehilfe unter dem Codefeld, nur bei einem Fehler des Codes geöffnet", () => {
    expect(konto).toContain('setFaktorFehler(x)');
    expect(konto).toContain('faktorFehler.zweifaktor === "falsch" ? faktorFehler : null');
  });

  it("Betreibercode, Verwalterschlüssel, Zugangscode: Einführung, QR und Codes über die Bausteine; Art je Abschnitt", () => {
    for (const b of ["<FaktorEinfuehrung", "<FaktorSchrittleiste", "<FaktorSchluessel", "<FaktorCodeHilfe", "<FaktorCodesVerwahren", "<FaktorNachEinrichtung"])
      expect(zf, b).toContain(b);
    expect(zf).toContain('art="betreiber"');
    expect(zf).toContain('art="verwalter"');
    expect(zf).toContain('art={betreiber ? "betreiber" : "zugang"}');
    expect(zf).toContain("const codesWeiter");
  });

  it("die Schlüssel-Anzeige steht nur im Baustein: die otpauth-Adresse erscheint nicht mehr als Text", () => {
    expect(/>\s*\{einrichtung\.otpauth\}\s*</.test(konto)).toBe(false);
    expect(/>\s*\{einrichtung\.otpauth\}\s*</.test(zf)).toBe(false);
    expect(/>\s*\{neu\.otpauth\}\s*</.test(konto)).toBe(false);
  });

  it("feste Werte in den Bausteinen: nur die zwei Farben der QR-Fläche, keine Radius-Zahlen (Tokens)", () => {
    const q = lies("src/komponenten/faktor-assistent.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect([...q.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]).sort()).toEqual(["#000", "#fff"]);
    expect(/borderRadius:\s*\d/.test(q)).toBe(false);
  });

  it("kein QR-Dienst im Netz, keine Abfrage in den Bausteinen", () => {
    const quellen = [lies("src/komponenten/faktor-assistent.jsx"), lies("src/lib/qr.js"), lies("src/lib/faktor-assistent.js")].join("\n");
    expect(quellen).not.toMatch(/qrserver|chart\.googleapis|quickchart|api\.qr|qrcode\.|goqr/i);
    expect(lies("src/komponenten/faktor-assistent.jsx")).not.toMatch(/\bfetch\(/);
    expect(lies("src/lib/qr.js")).not.toMatch(/\bfetch\(|XMLHttpRequest|import\s/);
  });

  it("die Anmeldemaske und das Konto-Rückspiel bleiben: Schalter der Kontowiederherstellung wird nirgends gesetzt", () => {
    const quellen = [konto, zf, lies("src/komponenten/faktor-assistent.jsx"), lies("src/lib/faktor-assistent.js")].join("\n");
    expect(quellen).not.toMatch(/CENTRIC_KONTOWIEDERHERSTELLUNG/);
  });
});

describe("Maske der Zugangscode-Einrichtung als Ganzes", () => {
  it("ZugangZweifaktor zeigt vor dem Stand die eingeklappte Einführung, dazu den Weg für verlorene Zugänge unverändert", async () => {
    const { ZugangZweifaktor } = await import("../src/betreiber-2fa.jsx");
    const m = renderToStaticMarkup(h(ZugangZweifaktor, { F }));
    expect(m).toContain("data-faktor-einfuehrung");
    expect(m).toContain("Warum ein zweiter Faktor?");
    expect(m).not.toMatch(/<details open/);   // vor dem Abfragen des Stands bleibt sie zu
    expect(m).toContain("Zweiter Faktor für deinen Zugangscode");
  });
  it("für den Betreibercode: Art betreiber", async () => {
    const { ZugangZweifaktor } = await import("../src/betreiber-2fa.jsx");
    const m = renderToStaticMarkup(h(ZugangZweifaktor, { F, betreiber: true }));
    expect(m).toContain("Zweiter Faktor für deinen Betreibercode");
    expect(m).toContain("data-faktor-einfuehrung");
  });
});

describe("Konto-Einrichtung: erster Schritt als Markup", () => {
  it("Einführung, Schritt 1 von 4, Passwort und Ersteinrichtungscode; ohne Code der Hinweis auf den Betreiber", async () => {
    const KJ = await import("../src/konto.jsx");
    const m = renderToStaticMarkup(h(KJ.FaktorEinrichten, { F, api: {}, email: "k@example.org" }));
    expect(m).toContain("Schritt 1 von 4");
    expect(m).toContain("Warum ein zweiter Faktor?");
    expect(m).toContain('id="konto-ecode"');
    expect(m).toContain('id="konto-faktor-passwort"');
    expect(m).toContain("data-konto-faktor-betreiber");
  });
});
