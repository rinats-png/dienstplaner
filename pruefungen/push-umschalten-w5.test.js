/* ==========================================================================
   PUSH UMSCHALTEN OHNE GANZSPEICHERN (W5, Befund aus dem Push-Browsernachweis)

   „Mitteilungen auf diesem Gerät“ ein- oder ausschalten schrieb zusätzlich
   einen Merker `pushSchluessel` an die eigene Person — über das
   Ganzspeichern des Bestands (mUpd). War der Stand der Seite veraltet (etwa
   nach einer Krankmeldung von einem anderen Gerät), kam für eine reine
   Geräteeinstellung der Dialog „Gleichzeitig bearbeitet“.

   Jetzt geht das Umschalten nur noch den schmalen Weg /zustellung/anmelden
   bzw. /zustellung/abmelden (speicher.js): Person, Betrieb und Raum nimmt
   der Server aus der Sitzung, nie aus dem Rumpf (zustellung-rechte-Prüfungen).
   Der Merker wurde nur von der Anzeige „Was geht wohin“ gelesen (der
   Versand nimmt das Push-Register); die Anzeige nimmt jetzt den Stand dieses
   Geräts (SP.pushAktiv()).
   ========================================================================== */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const sp = vi.hoisted(() => ({ pushEinschalten: vi.fn(async () => ({})), pushAusschalten: vi.fn(async () => {}) }));
vi.mock("../src/speicher.js", () => sp);

const lies = (p) => readFileSync(path.join(process.cwd(), p), "utf8");

describe("pushUmschalten: kein Schreiben des Bestands", () => {
  let akt, k;
  beforeEach(async () => {
    sp.pushEinschalten.mockClear(); sp.pushAusschalten.mockClear();
    const { aktionenAusschreibung } = await import("../src/app/aktionen/ausschreibung.js");
    k = { mUpd: vi.fn(), melde: vi.fn(), ref: { current: { session: { personId: "l1" } } }, sitz: {}, wer: "x" };
    akt = aktionenAusschreibung(k);
  });

  it("einschalten: nur der Zustellweg, kein mUpd, Rückmeldung", async () => {
    await akt.pushUmschalten(true);
    expect(sp.pushEinschalten).toHaveBeenCalledTimes(1);
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde).toHaveBeenCalledWith("Mitteilungen eingeschaltet.");
  });
  it("ausschalten: nur der Zustellweg, kein mUpd, Rückmeldung", async () => {
    await akt.pushUmschalten(false);
    expect(sp.pushAusschalten).toHaveBeenCalledTimes(1);
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde).toHaveBeenCalledWith("Mitteilungen ausgeschaltet.");
  });
  it("Fehler des Zustellwegs: Meldung, nichts geschrieben", async () => {
    sp.pushEinschalten.mockRejectedValueOnce(new Error("Du hast Mitteilungen abgelehnt."));
    await akt.pushUmschalten(true);
    expect(k.mUpd).not.toHaveBeenCalled();
    expect(k.melde).toHaveBeenCalledWith("Du hast Mitteilungen abgelehnt.");
  });
  it("ohne Person in der Sitzung: nichts", async () => {
    k.ref.current.session = {};
    await akt.pushUmschalten(true);
    expect(sp.pushEinschalten).not.toHaveBeenCalled();
    expect(k.mUpd).not.toHaveBeenCalled();
  });
});

describe("Anzeige „Was geht wohin“: Push nach dem Stand dieses Geräts", () => {
  it("zustellwege nimmt den Gerätestand, wenn er übergeben wird", async () => {
    const { zustellwege } = await import("../src/lib/zustellung.js");
    const p = { email: "a@b.example", zustellung: {}, pushSchluessel: true };
    const art = "planFreigegeben";
    expect(zustellwege(p, art).push).toBe(true);                       // ohne Angabe wie bisher der Merker
    expect(zustellwege(p, art, false).push).toBe(false);               // Gerät abgemeldet: kein Push, auch mit altem Merker
    expect(zustellwege({ ...p, pushSchluessel: null }, art, true).push).toBe(true);
    expect(zustellwege({ ...p, zustellung: { kanal: { push: false } } }, art, true).push).toBe(false);   // Sammelschalter bleibt
  });
  it("Einstellungen und Telefon übergeben SP.pushAktiv()", () => {
    expect(lies("src/ansichten/einstellungen.jsx")).toMatch(/zustellwege\(p, id, SP\.pushAktiv\(\)\)/);
    expect(lies("src/ansichten/mobil.jsx")).toMatch(/zustellwege\(p, id, SP\.pushAktiv\(\)\)/);
  });
  it("Quelltext: pushUmschalten schreibt keinen Merker mehr", () => {
    const q = lies("src/app/aktionen/ausschreibung.js");
    const teil = q.slice(q.indexOf("pushUmschalten:"), q.indexOf("pushUmschalten:") + 1200);
    expect(teil).not.toMatch(/mUpd|pushSchluessel/);
  });
});
