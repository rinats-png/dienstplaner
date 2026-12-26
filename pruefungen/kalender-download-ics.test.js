/* ==========================================================================
   W5 — KALENDERDATEI ZUM HERUNTERLADEN („Meine Schichten“ → Kalender)

   src/app/aktionen/begleitung.js (kalenderAbo) schrieb Betriebsname, Dienstname
   und Ort ungeschützt in TEXT-Eigenschaften. Komma und Semikolon sind dort
   Trennzeichen (RFC 5545 §3.3.11), ein Zeilenumbruch beginnt eine neue
   Eigenschaft — ein Ort mit Umbruch zerlegte die Datei. Der Serverfeed
   (server/funktionen/kalender.mjs, esc) maskiert bereits; hier dasselbe.
   ========================================================================== */
// zeit-ok: Die Datei umfasst die Tage ab heute; geprüft werden nur Textfelder, keine Daten.
import { describe, it, expect, beforeAll } from "vitest";

let aktionenBegleitung;
beforeAll(async () => {
  ({ aktionenBegleitung } = await import("../src/app/aktionen/begleitung.js"));
}, 120000);

const betrieb = () => ({
  id: "b1", name: "Haus Süd, Station 3; EG", bundesland: "HE",
  dienstarten: [{ id: "F", name: "Früh, kurz", kurz: "F", start: "06:00", ende: "14:00", ort: "Gebäude A; 2. OG\nRaum 5\\B",
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  qualifikationen: [], einspruenge: [], zyklus: { tage: ["F"], wochen: 1 }, anker: "2026-01-05",
  einheiten: [{ id: "e1", name: "E1", versatzTage: 0, versatz: 0 }],
  personen: [{ id: "a1", vorname: "Vor;name", nachname: "Nach,name", eintritt: "2020-01-01", wochenstunden: 40, status: "aktiv",
    rolle: "mitarbeiter", qualifikationen: [], qualNachweise: [], urlaubsanspruch: 30, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
  abweichungen: {}, abwesenheiten: [], einstellungen: { ruhezeit: 11 }, freigaben: {}, planstaende: {}, aenderungen: [],
});

function datei() {
  const m = betrieb();
  let ausgabe = null;
  const akt = aktionenBegleitung({ ref: { current: { mandanten: [m], session: { mandantId: "b1" } } },
    melde: () => {}, setAusgabe: (a) => { ausgabe = a; }, mUpd: () => {}, sitz: { mandant: m, person: m.personen[0] } });
  akt.kalenderAbo("a1");
  expect(ausgabe, "ohne Browser landet die Datei in der Ersatzanzeige").not.toBeNull();
  return ausgabe.inhalt;
}

describe("Kalenderdatei: TEXT-Werte nach RFC 5545 maskiert", () => {
  it("Komma, Semikolon, Rückstrich und Umbruch in Name, Ort und Betrieb sind maskiert", () => {
    const t = datei();
    expect(t).toContain("SUMMARY:Früh\\, kurz\r\n");
    expect(t).toContain("LOCATION:Gebäude A\\; 2. OG\\nRaum 5\\\\B\r\n");
    expect(t).toContain("DESCRIPTION:Haus Süd\\, Station 3\\; EG · ");
    expect(t).toContain("X-WR-CALNAME:Dienstplan Vor\\;name Nach\\,name\r\n");
  });
  it("jede Zeile ist eine Eigenschaft — kein Wert beginnt eine neue Zeile", () => {
    const t = datei();
    expect(t.replace(/\r\n/g, ""), "kein einzelnes CR oder LF in einem Wert").not.toMatch(/[\r\n]/);
    /* Anforderungsänderung W5 (Exportwege, 2026-12-03, src/lib/kalenderdatei.js): Die Datei endet jetzt mit CRLF (RFC 5545
       §3.1: jede Inhaltszeile endet mit CRLF), und lange Zeilen werden gefaltet (Fortsetzung beginnt mit Leerzeichen).
       Geprüft wird deshalb die entfaltete Datei ohne das leere Element hinter dem letzten CRLF. */
    const zeilen = t.replace(/\r\n[ \t]/g, "").split("\r\n").filter((z, i, a) => i < a.length - 1 || z !== "");
    expect(zeilen.length).toBeGreaterThan(10);
    for (const z of zeilen) expect(z, z).toMatch(/^[A-Z][A-Z-]*[;:]/);
  });
});
