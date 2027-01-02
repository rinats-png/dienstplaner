/* ==========================================================================
   W5 — Push in der Oberfläche (Befunde aus dem Browsernachweis Push Ende zu Ende, 2026-12-03)

   P-1  zustellwerte() rief GET /zustellung/schluessel ohne die Sitzung (kein Authorization-Kopf). Seit Nachtrag B7 verlangt der
        Server dort eine Sitzung (401 ohne) — die Oberfläche bekam deshalb nie den öffentlichen VAPID-Schlüssel, und
        „Mitteilungen auf diesem Gerät“ ließ sich nirgends einschalten („noch nicht eingerichtet“), obwohl VAPID gesetzt war.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const TOKEN = "w5-merkmal-nur-zum-pruefen";
let SP;
const aufrufe = [];

beforeAll(async () => {
  const speicher = (werte) => ({ getItem: (k) => (k in werte ? werte[k] : null), setItem: (k, v) => { werte[k] = String(v); },
    removeItem: (k) => { delete werte[k]; } });
  vi.stubGlobal("sessionStorage", speicher({ "centric:token": TOKEN }));
  vi.stubGlobal("localStorage", speicher({}));
  vi.stubGlobal("fetch", async (url, o = {}) => {
    aufrufe.push({ url: String(url), o });
    const kopf = new Headers(o.headers || {});
    const ok = kopf.get("authorization") === `Bearer ${TOKEN}`;
    return new Response(JSON.stringify(ok ? { vapid: "BPUBLIC", mail: false } : { fehler: "Nicht angemeldet." }),
      { status: ok ? 200 : 401, headers: { "content-type": "application/json" } });
  });
  SP = await import("../src/speicher.js");
});
afterAll(() => { vi.unstubAllGlobals(); });

/* P-2  Der Schalter „Mitteilungen auf diesem Gerät“ (Einstellungen, Telefon „Mehr“) zeigte die Browser-Erlaubnis
        (Notification.permission), nicht ob DIESES Gerät angemeldet ist. Mit erteilter Erlaubnis (früher erlaubt, Browser-
        Voreinstellung, nach dem Ausschalten) stand er auf „an“, ohne dass je eine Anmeldung bestand; ein Tipp schaltete dann
        AUS statt ein — Mitteilungen ließen sich so nie einschalten, und nach dem Ausschalten blieb der Schalter „an“.
        Jetzt: pushAktiv() = Erlaubnis UND gemerkte Anmeldung dieses Geräts (centric:pushgeraet, gesetzt beim Ein- und
        Ausschalten). */
describe("P-2: Schalterstand = Anmeldung dieses Geräts", () => {
  it("pushAktiv(): nur mit Erlaubnis und gemerktem Endpunkt", () => {
    vi.stubGlobal("Notification", { permission: "granted" });
    localStorage.removeItem("centric:pushgeraet");
    expect(SP.pushAktiv()).toBe(false);
    localStorage.setItem("centric:pushgeraet", "keins");
    expect(SP.pushAktiv()).toBe(false);
    localStorage.setItem("centric:pushgeraet", JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/x" }));
    expect(SP.pushAktiv()).toBe(true);
    vi.stubGlobal("Notification", { permission: "denied" });
    expect(SP.pushAktiv()).toBe(false);
  });
  it("Einstellungen und Telefon-„Mehr“ zeigen pushAktiv(), nicht die bloße Erlaubnis", async () => {
    const { readFileSync } = await import("node:fs");
    for (const f of ["src/ansichten/einstellungen.jsx", "src/ansichten/mobil.jsx"]) {
      const q = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
      expect(q, f).not.toContain("SP.pushErlaubt()");
      expect(q, f).toContain("SP.pushAktiv()");
    }
  });
});

describe("P-1: öffentlicher Push-Schlüssel mit Sitzung", () => {
  it("zustellwerte() schickt die Sitzung mit und bekommt den Schlüssel", async () => {
    aufrufe.length = 0;
    expect(await SP.zustellwerte()).toEqual({ vapid: "BPUBLIC", mail: false });
    const a = aufrufe.find((x) => x.url === "/zustellung/schluessel");
    expect(a).toBeTruthy();
    expect(new Headers(a.o.headers || {}).get("authorization")).toBe(`Bearer ${TOKEN}`);
  });
});
