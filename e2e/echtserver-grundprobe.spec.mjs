/* Grundprobe für den Echtserver-Modus (docs/acc45/WP-33-PLAYWRIGHT-AXE.md „Echtserver-Modus“), läuft auch lokal gegen den
   Wegwerfserver: Anmeldung jeder Rolle über die echte Anmeldeseite, Rollenmatrix (jede Rolle erreicht ihre eigene Hauptansicht),
   Navigation, Laden (Bestand mit ETag je Rolle) und Speichern (ein Hin-und-Zurück-Schreibvorgang als Leitung).
   Schreiben: nur im Betrieb, der als synthetisch gekennzeichnet ist (Name beginnt mit ZZ-E2E-, e2e/echtserver.mjs). Im Echtserver-
   Modus bricht der Test sonst ab; lokal ist der Demo-Bestand ein Wegwerfbestand. Die zusätzliche Dienstart wird am Ende wieder
   entfernt (zweiter Schreibvorgang); bleibt nach einem Abbruch etwas liegen, räumt der Betreiber den Testbetrieb in der
   Betreiberkonsole ab. Keine Zugangswerte in Ausgaben. Einmal je Lauf (Projekt 1024x768). */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";
import { BASIS, ROLLEN, ZUGAENGE_VAR, E2E_MODUS } from "./umgebung.mjs";
import { betriebGekennzeichnet, appZugangKopf } from "./echtserver.mjs";

const PROJEKT = "1024x768";
/** Hauptansicht je Rolle (wie e2e/barrierefreiheit.spec.mjs). */
const ANSICHT = { mitarbeiter: "Mein Plan", subplaner: "Personaleinsatz", planer: "Monatsplan", leitung: "Monatsplan", betriebsrat: "Monatsplan" };
const PROBE_ID = "ZE";

let zaehler = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  zaehler += 1;
  const kopf = { "content-type": "application/json", origin: new URL(BASIS).origin, ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...appZugangKopf(process.env, E2E_MODUS) };              // Proxy-Zugangsbeschränkung (docs/CADDY-UND-XFF.md Abschnitt 8)
  /* Lokal (eigener Server hinter „Proxy“ 127.0.0.1) zählen die Bremsen je Herkunft; am echten Server setzt der Proxy sie. */
  if (E2E_MODUS === "lokal") kopf["x-forwarded-for"] = `10.71.${Math.floor(zaehler / 250) % 250}.${(zaehler % 250) + 1}`;
  const a = await fetch(BASIS + pfad, { method: methode, headers: kopf, body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}), redirect: "error", signal: AbortSignal.timeout(30000) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
const codes = () => JSON.parse(process.env[ZUGAENGE_VAR] || "{}");
async function token(rolle) {
  const a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: codes()[rolle] } });
  if (a.status !== 200 || !a.token) throw new Error(`API-Anmeldung ${rolle}: Status ${a.status}`);
  return a.token;
}

test.describe("Grundprobe: Anmeldung, Rollenmatrix, Navigation, Laden, Speichern", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Einmal je Lauf (schont die Anmeldebremsen des Servers)");
  });

  for (const rolle of ROLLEN) {
    test(`Anmeldung und Hauptansicht der Rolle ${rolle}`, async ({ page }) => {
      await anmelden(page, rolle);
      expect(new URL(page.url()).origin, "Basis der Prüfung").toBe(new URL(BASIS).origin);
      await expect(page.locator(".m-tabs, .kopfleiste").first()).toBeVisible();
      await geheZu(page, ANSICHT[rolle]);
      await expect(page.locator("main, #wurzel, #root").first()).toBeVisible();
    });
  }

  test("Laden: jede Rolle bekommt ihren Bestand mit ETag; ohne Anmeldung nicht", async () => {
    expect((await api("/api/bestand")).status, "ohne Anmeldung").toBe(401);
    for (const rolle of ROLLEN) {
      const g = await api("/api/bestand", { token: await token(rolle) });
      expect(g.status, `Laden ${rolle}`).toBe(200);
      expect(typeof g.etag, `ETag ${rolle}`).toBe("string");
      expect(Array.isArray(g.bestand && g.bestand.mandanten), `Mandanten ${rolle}`).toBe(true);
    }
  });

  test("Speichern: eine Dienstart hinzufügen, lesen, wieder entfernen (nur im gekennzeichneten Testbetrieb)", async () => {
    const t = await token("leitung");
    const g = await api("/api/bestand", { token: t });
    expect(g.status).toBe(200);
    if (E2E_MODUS === "echtserver") expect(betriebGekennzeichnet(g.bestand), "Betrieb nicht als synthetisch gekennzeichnet: kein Schreibzugriff").toBe(true);
    const vorher = (g.bestand.mandanten[0].dienstarten || []).filter((d) => d.id !== PROBE_ID);
    const schreiben = async (dienstarten) => {
      const l = await api("/api/bestand", { token: t });
      const b = JSON.parse(JSON.stringify(l.bestand));
      b.mandanten[0].dienstarten = dienstarten;
      return api("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: l.etag } });
    };
    const probe = { id: PROBE_ID, name: "ZZ-E2E-Speicherprobe", kurz: "ZE", farbe: "#017070", start: "06:00", ende: "14:00", pause: 30, ort: "",
      posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
    try {
      const a = await schreiben([...vorher, probe]);
      expect(a.status, `Speichern: ${a.text || a.fehler || ""}`).toBe(200);
      const l = await api("/api/bestand", { token: t });
      expect((l.bestand.mandanten[0].dienstarten || []).some((d) => d.id === PROBE_ID && d.name === probe.name), "gespeicherte Dienstart wieder lesbar").toBe(true);
    } finally {
      const z = await schreiben(vorher);
      expect(z.status, "Zurücksetzen der Probe").toBe(200);
    }
    const ende = await api("/api/bestand", { token: t });
    expect((ende.bestand.mandanten[0].dienstarten || []).length, "Stand wie vorher").toBe(vorher.length);
  });
});
