/* ==========================================================================
   Stabilisierung 15.12.2026 (Betreiberentscheidung 3, „Verständlicher Fehlerzustand“): Was die Oberfläche aus den
   neuen Antworten des Servers macht — nur Texte und Fehlerbehandlung, keine neue Ansicht.

   Die Server liefert seit der Stabilisierung unter anderem:
   - 503 mit Grund und Hinweis in zwei Feldern (`fehler` = Grund, `text` = was zu tun ist), etwa BESTAND_UNLESBAR bei einer
     Sperre des Widerrufstands (je Raum oder global), KORREKTUR_SPEICHER bei sehr großen Beständen, ZUGANG_NICHT_BEENDET,
     den Wiederherstellungsschutz der Sicherungsschlüssel;
   - 503 SPEICHERN_BELEGT / LESEN_BELEGT mit Retry-After (Last);
   - 403 MONAT_ABGESCHLOSSEN beim Speichern in einen abgeschlossenen Monat;
   - 403 „Dieser Zugang ruht.“ / „zurückgezogen“ mit dem Hinweis, an wen man sich wendet.

   Vorher: die Oberfläche zeigte bei der Anmeldung nur den Grund (der Hinweis ging verloren), beim Widerruf eines
   Sicherungsschlüssels nicht, dass der Schlüssel weiter gilt, beim Speichern „Der Server konnte nicht speichern — Ein
   zweiter Versuch hilft oft“, beim Stempeln „offline gespeichert — sobald Netz da ist“ und beim Speichern in einen
   abgeschlossenen Monat „mit deiner Rolle nicht zulässig“.

   Keine Uhr, kein Netz: fetch ist ein Stellvertreter. Aufruf: npx vitest run pruefungen/fehlerzustaende-ui-1215.test.js
   ========================================================================== */
// zeit-ok: keine Uhr — geprüft werden Texte und die Zahl der Aufrufe (der Zeitgeber des Speicherns wird nicht abgewartet).

import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NichtGespeichert, SPEICHERLAGE, ABSAGE_ARTEN } from "../src/ansichten/speicherlage.jsx";
import { stempelWarteMeldung, pufferZustandText, mitVorlaeufigen, vorlaeufigText } from "../src/stempelvorgang.js";

const lokalerSpeicher = () => { const d = new Map(); return { getItem: (k) => (d.has(k) ? d.get(k) : null),
  setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k),
  key: (i) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };
const antwortVon = (status, d, kopf = {}) => ({ status, ok: status < 400, json: async () => { if (d === undefined) throw new Error("kein JSON"); return d; },
  text: async () => JSON.stringify(d), headers: { get: (k) => kopf[String(k).toLowerCase()] ?? null } });

/** Antworten je „METHODE /pfad“; alles andere 404. */
let aufrufe, tabelle;
function umgebung(t = {}) {
  aufrufe = [];
  tabelle = { "POST /api/anmelden": () => antwortVon(200, { token: "t-nur-zum-pruefen", name: "B", rolle: "leitung" }), ...t };
  globalThis.localStorage = lokalerSpeicher();
  globalThis.sessionStorage = lokalerSpeicher();
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, location: { reload: () => {} } };
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" };
  globalThis.fetch = (url, opt = {}) => {
    const art = `${opt.method || "GET"} ${String(url).split("?")[0]}`;
    aufrufe.push(art);
    const f = tabelle[art];
    return Promise.resolve(f ? f(opt) : antwortVon(404, {}));
  };
}
const bestand = (email) => ({ version: 9, mandanten: [{ id: "m1", name: "Haus", personen: [{ id: "p1", email }] }] });
const sperre = { fehler: "Der gespeicherte Stand ist gerade nicht vollständig lesbar.",
  text: "Es wurde nichts gespeichert. Bitte die Betriebsleitung bzw. den Betreiber verständigen.", code: "BESTAND_UNLESBAR" };

beforeEach(() => { vi.resetModules(); });

/** Eine Änderung speichern lassen; die Lage kommt über onFehler. */
async function speichernMit(SP, status, daten, kopf = {}) {
  tabelle["PUT /api/bestand"] = () => antwortVon(status, daten, kopf);
  let lage = null;
  SP.schreib(bestand("neu@beispiel.example"), { onFehler: (l) => { lage = l; } });
  await SP.schreibenAbschliessen();
  return lage;
}

describe("Anmeldung mit Code: Grund und Hinweis des Servers", () => {
  it("503 Widerrufstand/Last: beide Sätze, einmal versucht", async () => {
    umgebung({ "POST /api/anmelden": () => antwortVon(503, { fehler: "Gerade nicht verfügbar.", text: "Bitte später erneut versuchen." }) });
    const SP = await import("../src/speicher.js");
    const e = await SP.anmelden("code-nur-zum-pruefen", false).then(() => null, (x) => x);
    expect(e.message).toBe("Gerade nicht verfügbar. Bitte später erneut versuchen.");
    expect(e.status).toBe(503);
    expect(aufrufe.filter((a) => a === "POST /api/anmelden")).toHaveLength(1);
  });

  it("403 ruhender oder zurückgezogener Zugang: der Hinweis, an wen man sich wendet, geht nicht verloren", async () => {
    umgebung({ "POST /api/anmelden": () => antwortVon(403, { fehler: "Dieser Zugang ruht.", text: "Bitte wende dich an die Organisationsleitung." }) });
    const SP = await import("../src/speicher.js");
    const e = await SP.anmelden("code-nur-zum-pruefen", false).then(() => null, (x) => x);
    expect(e.message).toBe("Dieser Zugang ruht. Bitte wende dich an die Organisationsleitung.");
  });

  it("401 unbekannter Code: unverändert nur der Satz des Servers", async () => {
    umgebung({ "POST /api/anmelden": () => antwortVon(401, { fehler: "Unbekannter Zugangscode." }) });
    const SP = await import("../src/speicher.js");
    const e = await SP.anmelden("code-nur-zum-pruefen", false).then(() => null, (x) => x);
    expect(e.message).toBe("Unbekannter Zugangscode.");
  });

  it("503 ohne lesbare Antwort (Proxy): unverändert „Keine Verbindung“-Text der Anmeldung", async () => {
    umgebung({ "POST /api/anmelden": () => antwortVon(503, undefined) });
    const SP = await import("../src/speicher.js");
    const e = await SP.anmelden("code-nur-zum-pruefen", false).then(() => null, (x) => x);
    expect(e.message).toMatch(/Keine Verbindung zum Server/);
  });
});

describe("Laden des Bestands bei 503", () => {
  it("Sperre des Widerrufstands: Grund und Hinweis stehen auf der Ladefehlerseite, keine automatische Wiederholung", async () => {
    umgebung({ "GET /api/bestand": () => antwortVon(503, sperre) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.lies().then(() => null, (x) => x);
    expect(e.message).toBe(`${sperre.fehler} ${sperre.text}`);
    expect(aufrufe.filter((a) => a === "GET /api/bestand")).toHaveLength(1);
  });

  it("dauerhafte Absage wegen der Größe (KORREKTUR_SPEICHER ohne Retry-After): ebenfalls einmal, mit beiden Sätzen", async () => {
    const gross = { fehler: "Dieser Betrieb ist für diese Aktion zu groß für den Speicher.",
      text: "Es wurde nichts gespeichert. Ein neuer Versuch hilft voraussichtlich nicht; bitte den Betreiber verständigen.", code: "KORREKTUR_SPEICHER" };
    umgebung({ "GET /api/bestand": () => antwortVon(503, gross) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.lies().then(() => null, (x) => x);
    expect(e.message).toContain(gross.fehler);
    expect(e.message).toContain("bitte den Betreiber verständigen");
    expect(aufrufe.filter((a) => a === "GET /api/bestand")).toHaveLength(1);
  });
});

describe("Speichern bei 503 und 403: die Eingabe bleibt, die Lage sagt, was los ist", () => {
  it("Sperre (BESTAND_UNLESBAR): Lage „sperre“ mit dem ganzen Satz des Servers, Auftrag bleibt liegen, kein zweiter Versuch von selbst", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const lage = await speichernMit(SP, 503, sperre);
    expect(lage.art).toBe("sperre");
    expect(lage.grund).toBe(`${sperre.fehler} ${sperre.text}`);
    expect(lage.status).toBe(503);
    expect(SP.ausstehend()).not.toBeNull();            // nichts verworfen
    expect(SP.ausstehenderBestand()).not.toBeNull();
    expect(aufrufe.filter((a) => a === "PUT /api/bestand")).toHaveLength(1);
  });

  it("Last (SPEICHERN_BELEGT mit Retry-After): „zu viele Anfragen“, nicht „Fehler auf der Gegenseite“", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const lage = await speichernMit(SP, 503, { fehler: "Gerade wird sehr viel gespeichert.",
      text: "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.", code: "SPEICHERN_BELEGT" }, { "retry-after": "5" });
    expect(lage.art).toBe("zuViel");
    expect(aufrufe.filter((a) => a === "PUT /api/bestand")).toHaveLength(1);
  });

  it("503 ohne Erklärung (Proxy, Neustart): wie bisher „server“", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const lage = await speichernMit(SP, 503, undefined);
    expect(lage.art).toBe("server");
  });

  it("403 MONAT_ABGESCHLOSSEN: nicht „mit deiner Rolle nicht zulässig“, sondern der abgeschlossene Monat; der Grund des Servers steht dabei", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const lage = await speichernMit(SP, 403, { fehler: "Keine Schreibberechtigung.", code: "MONAT_ABGESCHLOSSEN", monat: "2026-11",
      text: "Der Monat November 2026 ist abgeschlossen. Darin ändert sich nichts mehr." });
    expect(lage.art).toBe("monatAbgeschlossen");
    expect(lage.text).toContain("November 2026 ist abgeschlossen");
    expect(SP.ausstehend()).not.toBeNull();
  });

  it("403 ohne Code bleibt „keinRecht“ (fail-safe, unverändert)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const lage = await speichernMit(SP, 403, { fehler: "Keine Schreibberechtigung." });
    expect(lage.art).toBe("keinRecht");
  });
});

describe("Leiste „nicht gespeichert“: Texte der neuen Lagen", () => {
  const zeige = (lage) => renderToStaticMarkup(h(NichtGespeichert, { lage, melde: () => {}, aufGeloest: () => {} }));

  it("„sperre“: nennt, dass nichts gespeichert ist und die Arbeit erhalten bleibt, zeigt den Grund, bietet erneut senden und Datei", () => {
    const l = SPEICHERLAGE.sperre;
    expect(l).toBeTruthy();
    expect(l.titel).toMatch(/nicht angenommen|nicht gespeichert/);
    expect(l.text).toMatch(/nichts gespeichert|nicht gespeichert/i);
    expect(l.text).not.toMatch(/Ein zweiter Versuch hilft oft/);
    expect(l.nochmal).toBe(true);
    const html = zeige({ art: "sperre", text: "BESTAND_UNLESBAR", grund: `${sperre.fehler} ${sperre.text}`, status: 503, zeit: "2026-12-15T08:00:00.000Z" });
    expect(html).toContain("Begründung: Der gespeicherte Stand ist gerade nicht vollständig lesbar.");
    expect(html).toContain("Noch einmal senden");
    expect(html).toContain("Als Datei sichern");
  });

  it("„monatAbgeschlossen“: sagt, dass es nicht an der Rolle liegt; verwerfen und neu laden möglich; zählt als Absage", () => {
    const l = SPEICHERLAGE.monatAbgeschlossen;
    expect(l).toBeTruthy();
    expect(l.titel).toMatch(/abgeschlossen/i);
    expect(l.text).toMatch(/nicht an deiner Rolle/);
    expect(l.nochmal).toBeFalsy();
    expect(l.verwerfen).toBe(true);
    expect(ABSAGE_ARTEN).toContain("monatAbgeschlossen");
    const html = zeige({ art: "monatAbgeschlossen", text: "Der Monat November 2026 ist abgeschlossen.", status: 403, zeit: "z" });
    expect(html).toContain("Der Monat November 2026 ist abgeschlossen.");
    expect(html).toContain("Änderungen verwerfen und neu laden");
  });
});

describe("Stempeln: Server nimmt nicht an ist nicht „offline“", () => {
  it("Meldung nach dem Tippen bei 503 BESTAND_UNLESBAR / KORREKTUR_SPEICHER: erreichbar, nicht angenommen, auf dem Gerät gespeichert", () => {
    for (const code of ["BESTAND_UNLESBAR", "KORREKTUR_SPEICHER", "SPEICHERN_GESTOPPT"]) {
      const t = stempelWarteMeldung("start", { status: 503, code });
      expect(t, code).not.toMatch(/offline|Netz/i);
      expect(t, code).toMatch(/auf dem Gerät gespeichert/);
      expect(t, code).toMatch(/Betriebsleitung/);
    }
  });

  it("Last und Netz bleiben unverändert", () => {
    expect(stempelWarteMeldung("ende", { status: 503, code: "SPEICHERN_BELEGT" })).toMatch(/gerade ausgelastet/);
    expect(stempelWarteMeldung("ende", { status: 0 })).toMatch(/offline gespeichert/);
  });

  it("Anzeige im Puffer und an der Stempeluhr: eigener Text, ohne „offline“", () => {
    const ev = { id: "e1", zustand: "wartet", art: "start", datum: "2026-12-15", erfasstAm: "2026-12-15T07:00:00.000Z",
      fehler: { status: 503, code: "BESTAND_UNLESBAR", grund: "x" } };
    expect(pufferZustandText(ev)).not.toMatch(/offline/);
    expect(pufferZustandText(ev)).toMatch(/^vorläufig/);
    const tab = mitVorlaeufigen({}, "p1", [ev]);
    const st = Object.values(tab)[0];
    expect(st.vorlaeufig).toBe(true);
    expect(vorlaeufigText(st)).toBe(pufferZustandText(ev));
  });

  it("direktes Stempeln (ältere Server ohne Puffer): Grund und Hinweis bei 503", async () => {
    umgebung({ "POST /api/stempeln": () => antwortVon(503, sperre) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.stempeln("2026-12-15", "start", null).then(() => null, (x) => x);
    expect(e.message).toBe(`${sperre.fehler} ${sperre.text}`);
  });
});

describe("Sicherungsschlüssel und Betreiberwege", () => {
  it("Widerruf nicht gespeichert (503): „Der Schlüssel gilt weiter“ steht in der Meldung", async () => {
    umgebung({ "DELETE /api/sicherungsschluessel": () => antwortVon(503, { fehler: "Der Widerruf konnte nicht gespeichert werden.",
      text: "Der Schlüssel gilt weiter. Bitte versuche es gleich noch einmal.", widerrufen: 0 }) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.schluesselWiderrufen("abcd1234").then(() => null, (x) => x);
    expect(e.message).toBe("Der Widerruf konnte nicht gespeichert werden. Der Schlüssel gilt weiter. Bitte versuche es gleich noch einmal.");
  });

  it("Liste der Schlüssel bei 503: Grund und Hinweis", async () => {
    umgebung({ "GET /api/sicherungsschluessel": () => antwortVon(503, { fehler: "Die Schlüssel lassen sich gerade nicht zählen.", text: "Bitte versuche es gleich noch einmal." }) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.schluesselUebersicht().then(() => null, (x) => x);
    expect(e.message).toBe("Die Schlüssel lassen sich gerade nicht zählen. Bitte versuche es gleich noch einmal.");
  });

  it("Zugang sperren, Widerrufbuch nicht beschrieben (503, Sperre wirksam): die Meldung sagt, dass er gesperrt ist", async () => {
    const text = "Der Zugang ist gesperrt und seine Sitzungen sind beendet. Dass er auch nach dem Zurückspielen einer älteren Sicherung gesperrt bleibt, ist noch nicht festgehalten.";
    umgebung({ "POST /api/zugang-sperren": () => antwortVon(503, { fehler: "Widerruf wirksam, Widerrufbuch nicht beschrieben.", text, widerrufWirksam: true }) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const e = await SP.zugangSperren({ kennung: "abcd1234" }).then(() => null, (x) => x);
    expect(e.message).toContain("Der Zugang ist gesperrt");
    expect(e.widerrufWirksam).toBe(true);
  });
});

describe("Mailbestätigung (Z19): der Hinweis nennt, woran das Speichern scheiterte", () => {
  it("Speichern abgelehnt (503 Sperre): „Die Adresse ist noch nicht gespeichert“ mit dem Grund, ohne Verweis auf eine Meldung mit anderem Wortlaut", async () => {
    umgebung({ "PUT /api/bestand": () => antwortVon(503, sperre),
      "POST /zustellung/mailbestaetigung/anfordern": () => antwortVon(200, { ok: true }) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    SP.schreib(bestand("neu@beispiel.example"), {});
    const r = await SP.mailBestaetigungAnfordern();
    expect(aufrufe).not.toContain("POST /zustellung/mailbestaetigung/anfordern");
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/^Die Adresse ist noch nicht gespeichert/);
    expect(r.text).toContain(sperre.fehler);
    expect(r.text).not.toContain("„Nicht gespeichert“");
  });

  it("Server weist die Anforderung ab (503 mit Grund und Hinweis): beide Sätze", async () => {
    umgebung({ "POST /zustellung/mailbestaetigung/anfordern": () => antwortVon(503, { fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen.", code: "BESTAND_UNLESBAR" }) });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const r = await SP.mailBestaetigungAnfordern();
    expect(r.ok).toBe(false);
    expect(r.text).toBe("Gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.");
  });
});
