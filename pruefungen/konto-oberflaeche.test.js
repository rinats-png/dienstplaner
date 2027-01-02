/* ==========================================================================
   W5 — KONTO AUF DER ANMELDESEITE (src/lib/konto-api.js, src/konto.jsx, src/main.jsx)

   - Gleichlauf mit dem Server: Pfad des Bestätigungslinks, Mindestlänge des Passworts,
     Ablageschlüssel des Arbeitsmerkmals (src/speicher.js).
   - Meldungen: Bremse (429 mit Wartezeit), fremde Herkunft, Hinweis des Servers, abgeschaltete Registrierung, Netz.
   - Token nur aus dem Fragment; Aufrufe gehen an die Serverwege, ohne Merkmal im Rumpf.
   Der Browser-Ablauf (Registrierung → Mail → Link → Passwort → Anmeldung → Arbeitsbereich) ist mit Playwright
   gegen server.mjs und einen lokalen SMTP-Empfänger belegt (Bericht W5).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as K from "../src/lib/konto-api.js";
import { VERIFIZIERUNGSPFAD } from "../server/lib/registrierung.mjs";
import { MINDESTLAENGE } from "../server/lib/passwoerter.mjs";
import { ZURUECKSETZPFAD } from "../server/lib/passwortzuruecksetzen.mjs";

const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
/** Attrappe für fetch: hält die Aufrufe fest, antwortet mit status/rumpf. */
const attrappe = (status, rumpf) => {
  const aufrufe = [];
  const f = async (url, o) => { aufrufe.push({ url, o }); return { status, json: async () => rumpf }; };
  return { f, aufrufe };
};

describe("Gleichlauf mit Server und Speicher", () => {
  it("Pfad des Bestätigungslinks, Mindestlänge und Ablageschlüssel stimmen", () => {
    expect(K.VERIFIZIERUNGSPFAD).toBe(VERIFIZIERUNGSPFAD);
    expect(K.PASSWORT_MIN).toBe(MINDESTLAENGE);
    expect(quelle("../src/speicher.js")).toContain(`const SCHLUESSEL = "${K.TOKEN_SCHLUESSEL}";`);
  });
  it("main.jsx bedient den Pfad des Links und zeigt den Kontoeinstieg", () => {
    const m = quelle("../src/main.jsx");
    expect(m).toContain("istVerifizierungsAdresse(window.location.pathname)");
    expect(m).toContain("<VerifizierenSeite");
    expect(m).toContain("<KontoEinstieg");
    expect(K.istVerifizierungsAdresse("/verifizieren")).toBe(true);
    expect(K.istVerifizierungsAdresse("/verifizieren/")).toBe(true);
    expect(K.istVerifizierungsAdresse("/")).toBe(false);
  });
  it("Passwort zurücksetzen: Pfad des Links wie im Server, Landeseite in main.jsx, Verweis in der Anmeldung", () => {
    expect(K.ZURUECKSETZPFAD).toBe(ZURUECKSETZPFAD);
    const m = quelle("../src/main.jsx");
    expect(m).toContain("istZuruecksetzAdresse(window.location.pathname)");
    expect(m).toContain("<ZuruecksetzenSeite");
    expect(quelle("../src/konto.jsx")).toContain("Passwort vergessen?");
    expect(quelle("../src/konto.jsx")).not.toMatch(/Zurücksetzen per E-Mail gibt es noch nicht/);
    expect(K.istZuruecksetzAdresse("/zuruecksetzen")).toBe(true);
    expect(K.istZuruecksetzAdresse("/zuruecksetzen/")).toBe(true);
    expect(K.istZuruecksetzAdresse("/verifizieren")).toBe(false);
  });
});

describe("Meldungen", () => {
  it("Bremse: Text des Servers mit Wartezeit", () => {
    expect(K.meldung(429, { fehler: "zu viele Anfragen", text: "Bitte in 5 Minuten erneut versuchen.", wartet: 300 }))
      .toBe("Bitte in 5 Minuten erneut versuchen.");
    expect(K.meldung(429, null)).toMatch(/Zu viele Versuche/);
  });
  it("fremde Herkunft, Hinweis des Servers, abgeschaltete Registrierung, Vorgabe", () => {
    expect(K.meldung(403, { fehler: "fremde-herkunft" })).toMatch(/Seite neu/);
    expect(K.meldung(401, { fehler: "zugangsdaten", hinweis: "E-Mail-Adresse oder Passwort stimmen nicht." }))
      .toBe("E-Mail-Adresse oder Passwort stimmen nicht.");
    expect(K.meldung(404, { fehler: "nicht-verfuegbar" })).toBe("Die Registrierung ist derzeit nicht verfügbar.");
    expect(K.meldung(500, {})).toMatch(/nicht geklappt/);
  });
  it("Netzfehler: verständlich, Status 0", async () => {
    const f = async () => { throw new TypeError("Failed to fetch"); };
    await expect(K.registrieren({ email: "a@b.example" }, f)).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/Keine Verbindung/) });
  });
  it("zweiter Faktor: Kennzeichen kommt beim Aufrufer an", async () => {
    const { f } = attrappe(401, { ok: false, fehler: "zweifaktor", zweifaktor: "erforderlich", hinweis: "Bitte den Code aus der App eingeben." });
    await expect(K.anmelden("a@b.example", "x", undefined, f)).rejects.toMatchObject({ zweifaktor: "erforderlich",
      message: "Bitte den Code aus der App eingeben." });
  });
});

describe("Aufrufe", () => {
  it("Registrierung, Bestätigung, Passwort, Anmeldung, Betrieb, Abmelden: richtige Wege, nur die nötigen Felder", async () => {
    const { f, aufrufe } = attrappe(200, { ok: true, hinweis: "h", fortsetzung: "F", passwortFehlt: true, token: "T", mitgliedschaften: [{ raum: "r1", name: "Haus" }] });
    await K.registrieren({ email: "a@b.example", vorname: "A", nachname: "B", betriebsname: "C" }, f);
    await K.verifizieren("tok", f);
    await K.erstesPasswort("F", "lange passphrase hier", f);
    await K.anmelden("a@b.example", "pw", undefined, f);
    expect(await K.mitgliedschaften(f)).toEqual([{ raum: "r1", name: "Haus" }]);
    await K.betriebOeffnen("r1", f);
    await K.abmelden(f);
    expect(aufrufe.map((a) => `${a.o.method} ${a.url}`)).toEqual([
      "POST /api/registrierung", "POST /api/registrierung/verifizieren", "POST /api/registrierung/passwort",
      "POST /api/account/anmelden", "GET /api/account/mitgliedschaften", "POST /api/account/betrieb", "POST /api/account/abmelden"]);
    expect(JSON.parse(aufrufe[3].o.body)).toEqual({ email: "a@b.example", passwort: "pw" });
    expect(JSON.parse(aufrufe[5].o.body)).toEqual({ raum: "r1" });
    for (const a of aufrufe) expect(a.o.credentials).toBe("same-origin");
  });
  it("Passwort vergessen und zurücksetzen: richtige Wege, nur die nötigen Felder", async () => {
    const { f, aufrufe } = attrappe(200, { ok: true, hinweis: "h" });
    await K.passwortVergessen("a@b.example", f);
    await K.passwortZuruecksetzen("tok", "lange passphrase hier", f);
    expect(aufrufe.map((a) => `${a.o.method} ${a.url}`)).toEqual([
      "POST /api/account/passwort-vergessen", "POST /api/account/passwort-zuruecksetzen"]);
    expect(JSON.parse(aufrufe[0].o.body)).toEqual({ email: "a@b.example" });
    expect(JSON.parse(aufrufe[1].o.body)).toEqual({ token: "tok", passwort: "lange passphrase hier" });
    await expect(K.passwortZuruecksetzen("x", "y", attrappe(400, { ok: false, fehler: "passwort", hinweis: "zu kurz" }).f))
      .rejects.toMatchObject({ fehler: "passwort", message: "zu kurz" });
  });
  it("Sitzung: 401 heißt nicht angemeldet, kein Fehler", async () => {
    expect(await K.sitzung(attrappe(401, { ok: false, angemeldet: false }).f)).toEqual({ angemeldet: false });
    expect(await K.sitzung(attrappe(200, { ok: true, angemeldet: true, email: "a@b.example" }).f)).toEqual({ angemeldet: true, email: "a@b.example" });
  });
  it("Token nur aus dem Fragment; Arbeitsmerkmal nur für diesen Reiter", () => {
    expect(K.tokenAusFragment("#token=abcDEF123_-xyz")).toBe("abcDEF123_-xyz");
    expect(K.tokenAusFragment("#x=1&token=abcdefghijkl")).toBe("abcdefghijkl");
    expect(K.tokenAusFragment("")).toBe(null);
    expect(K.tokenAusFragment("#token=<script>")).toBe(null);
    const ablage = new Map();
    K.arbeitssitzungAblegen("merkmal", { setItem: (k, v) => ablage.set(k, v) });
    expect([...ablage]).toEqual([["centric:token", "merkmal"], ["centric:anmeldeweg", "konto"]]);   // 13.12.: Merker für den Weg nach dem Sitzungsende
  });
});
