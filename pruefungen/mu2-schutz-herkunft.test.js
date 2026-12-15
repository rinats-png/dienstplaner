/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Herkunftsprüfung für Cookie-gestützte Wege (server/lib/schutz.mjs)

   herkunftStreng ist die CSRF-Grenze der Wege mit dem Konto-Cookie (anmeldung.mjs). Mutant H02 (andere Methoden als POST
   erlaubt) überlebte die bisherigen Prüfungen, weil keine Prüfung die Funktion unmittelbar ansprach (Bericht stabil/mu2.md).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { herkunftStreng } from "../server/lib/schutz.mjs";

const EIGEN = "https://app.centric-dienstplanung.de";
const anfrage = (methode, kopf = {}, url = `${EIGEN}/api/konto/abmelden`) => new Request(url, { method: methode, headers: kopf });
const vorher = process.env.CENTRIC_BASIS;
afterEach(() => { if (vorher === undefined) delete process.env.CENTRIC_BASIS; else process.env.CENTRIC_BASIS = vorher; });

describe("MU2: herkunftStreng", () => {
  it("Lesen (GET, HEAD) ist frei, solange der Browser nicht cross-site oder same-site meldet", () => {
    for (const m of ["GET", "HEAD"]) {
      expect(herkunftStreng(anfrage(m)), m).toBe(true);
      expect(herkunftStreng(anfrage(m, { "sec-fetch-site": "same-origin" })), `${m} same-origin`).toBe(true);
      expect(herkunftStreng(anfrage(m, { "sec-fetch-site": "none" })), `${m} none`).toBe(true);
      expect(herkunftStreng(anfrage(m, { "sec-fetch-site": "cross-site" })), `${m} cross-site`).toBe(false);
      expect(herkunftStreng(anfrage(m, { "sec-fetch-site": "same-site" })), `${m} same-site`).toBe(false);
    }
  });

  it("Zustandsändernd ist ausschliesslich POST: PUT, PATCH, DELETE und andere sind auch mit eigenem Ursprung abgewiesen", () => {
    for (const m of ["PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(herkunftStreng(anfrage(m, { origin: EIGEN, "sec-fetch-site": "same-origin" })), m).toBe(false);
      expect(herkunftStreng(anfrage(m, { "sec-fetch-site": "same-origin" })), `${m} ohne Origin`).toBe(false);
    }
  });

  it("POST: ohne Origin nur mit sec-fetch-site: same-origin; mit Origin nur der eigene; fremder, cross-site und same-site nie", () => {
    expect(herkunftStreng(anfrage("POST")), "ohne alles (curl)").toBe(false);
    expect(herkunftStreng(anfrage("POST", { "sec-fetch-site": "none" })), "none ohne Origin").toBe(false);
    expect(herkunftStreng(anfrage("POST", { "sec-fetch-site": "same-origin" })), "same-origin ohne Origin").toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: "null", "sec-fetch-site": "same-origin" })), "Origin null, same-origin").toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: "null" })), "Origin null ohne Metadaten").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: EIGEN })), "eigener Origin").toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: EIGEN, "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: "https://boese.example" })), "fremder Origin").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "https://app.centric-dienstplanung.de.boese.example" })), "Anhängsel am Namen").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "http://app.centric-dienstplanung.de" })), "falsches Schema").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: EIGEN, "sec-fetch-site": "cross-site" })), "cross-site trotz eigenem Origin").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: EIGEN, "sec-fetch-site": "same-site" })), "same-site trotz eigenem Origin").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "kein ursprung" })), "unlesbarer Origin").toBe(false);
  });

  it("örtlicher Ursprung nur, wenn die Anfrage selbst örtlich adressiert ist und Schema, Name und Port übereinstimmen", () => {
    const lokal = "http://127.0.0.1:3000";
    expect(herkunftStreng(anfrage("POST", { origin: lokal }, `${lokal}/api/x`)), "örtlich zu örtlich").toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: "https://127.0.0.1:3000" }, `${lokal}/api/x`)), "anderes Schema").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "http://127.0.0.1:4000" }, `${lokal}/api/x`)), "anderer Port").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: lokal }, `${EIGEN}/api/x`)), "örtlicher Origin an eine nicht örtliche Anfrage").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "http://localhost.boese.example" }, "http://localhost.boese.example/api/x")), "erfundener örtlicher Name").toBe(false);
  });

  it("die eigene Adresse kommt aus CENTRIC_BASIS, nie aus der Anfrage", () => {
    process.env.CENTRIC_BASIS = "https://zweite.example/";
    expect(herkunftStreng(anfrage("POST", { origin: "https://zweite.example" })), "neue Adresse").toBe(true);
    expect(herkunftStreng(anfrage("POST", { origin: EIGEN })), "alte Adresse").toBe(false);
    expect(herkunftStreng(anfrage("POST", { origin: "https://boese.example", host: "boese.example", "x-forwarded-host": "boese.example" }, "https://boese.example/api/x"))).toBe(false);
  });
});
