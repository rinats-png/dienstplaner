/* W3 (Belegfahrt Betreiber-Anmeldemaske, 2026-12-03): Unter Pflicht ohne eingerichteten Faktor meldet der Server
   `zweifaktor: "einrichten"`. Die Maske zeigte darauf das Feld „Code aus der Authenticator-App“ (es gibt noch keinen Code) und den
   Servertext mit „zweifaktorAktion: beginnen, dann bestaetigen“; die Einrichtung lag zugeklappt dahinter. anmeldeFaktorLage
   entscheidet: Einrichtung aufklappen, kein Codefeld, verständlicher Text. Nach der Bestätigung zählt der Stand die eben
   ausgegebenen Wiederherstellungscodes (vorher „0 übrig“). */
import { describe, it, expect } from "vitest";
import { anmeldeFaktorLage, standNachBestaetigung } from "../src/betreiber-2fa.jsx";

describe("Anmeldemaske: zweiter Faktor", () => {
  it("Pflicht, nicht eingerichtet: Einrichtung offen, kein Codefeld, Text ohne API-Begriffe", () => {
    const l = anmeldeFaktorLage({ message: "Für Betreiberzugänge ist ein zweiter Faktor Pflicht. Bitte zuerst einrichten (zweifaktorAktion: beginnen, dann bestaetigen).", zweifaktor: "einrichten" });
    expect(l.codeFeld).toBe(false);
    expect(l.einrichtungOffen).toBe(true);
    expect(l.text).not.toMatch(/zweifaktorAktion|bestaetigen\)/);
    expect(l.text).toMatch(/Einrichten/);
  });
  it("Faktor eingerichtet, Code fehlt/falsch: Codefeld wie bisher, Servertext", () => {
    expect(anmeldeFaktorLage({ message: "Code fehlt.", zweifaktor: "erforderlich" })).toEqual({ codeFeld: true, einrichtungOffen: false, text: "Code fehlt." });
    expect(anmeldeFaktorLage({ message: "Der Code stimmt nicht.", zweifaktor: "falsch" }).codeFeld).toBe(true);
  });
  it("ohne Faktorangabe: nichts ändert sich", () => {
    expect(anmeldeFaktorLage({ message: "Unbekannter Zugangscode." })).toEqual({ codeFeld: false, einrichtungOffen: false, text: "Unbekannter Zugangscode." });
    expect(anmeldeFaktorLage(null)).toEqual({ codeFeld: false, einrichtungOffen: false, text: "" });
  });
  it("nach der Bestätigung: aktiv, Zahl der Wiederherstellungscodes aus der Antwort", () => {
    expect(standNachBestaetigung({ aktiv: false, wiederherstellungUebrig: 0, pflicht: true }, { wiederherstellung: ["a", "b", "c"] }))
      .toEqual({ aktiv: true, ausstehend: false, wiederherstellungUebrig: 3, pflicht: true });
  });
});
