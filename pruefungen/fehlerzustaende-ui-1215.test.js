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

/* ---------------------------------------------------------------------------
   Review-Auflagen (stabil/review-ui.md, 15.12.): A1, H1, H3 und der Einladungstext
   --------------------------------------------------------------------------- */
describe("A1: die Leiste „sperre“ geht weg, sobald wieder gespeichert ist", () => {
  it("503-Sperre, danach gelingt ein Speichern: Leiste weg (wie bei server, zuViel, regel)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    let leiste = null;
    tabelle["PUT /api/bestand"] = () => antwortVon(503, sperre);
    SP.schreib(bestand("a@beispiel.example"), { onFehler: (l) => { leiste = l; } });
    await SP.schreibenAbschliessen();
    expect(leiste.art).toBe("sperre");
    tabelle["PUT /api/bestand"] = () => antwortVon(200, { ok: true }, { etag: '"2"' });
    SP.schreib(bestand("b@beispiel.example"), { onGespeichert: () => { leiste = SP.lageNachSpeichern(leiste); } });
    await SP.schreibenAbschliessen();
    expect(SP.ausstehend()).toBeNull();
    expect(leiste).toBeNull();
  });

  it("solange noch etwas aussteht, bleibt sie; der abgeschlossene Monat bleibt wie eintragFest stehen", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const monat = { art: "monatAbgeschlossen", text: "x" };
    expect(SP.lageNachSpeichern(monat)).toBe(monat);
    expect(SP.lageNachSpeichern({ art: "sperre" })).toBeNull();
  });
});

describe("H1: „offline“ nur, wenn der Server wirklich nicht geantwortet hat", () => {
  it("500, 502, 504, 408: weder „offline“ noch „Netz“ in Meldung, Puffer und Stempeluhr", () => {
    for (const status of [500, 502, 504, 408]) {
      const t = stempelWarteMeldung("start", { status });
      expect(t, String(status)).not.toMatch(/offline|Netz/i);
      expect(t, String(status)).toMatch(/auf dem Gerät gespeichert/);
      const ev = { id: "e1", zustand: "wartet", art: "start", datum: "2026-12-15", erfasstAm: "2026-12-15T07:00:00.000Z", fehler: { status } };
      expect(pufferZustandText(ev), String(status)).not.toMatch(/offline/);
      const st = Object.values(mitVorlaeufigen({}, "p1", [ev]))[0];
      expect(vorlaeufigText(st), String(status)).toBe(pufferZustandText(ev));
    }
  });

  it("ohne Antwort (Status 0 oder fehlt) bleibt es „offline“", () => {
    expect(stempelWarteMeldung("start", { status: 0 })).toMatch(/offline gespeichert/);
    expect(pufferZustandText({ zustand: "wartet", fehler: { status: 0 } })).toBe("vorläufig (offline gespeichert)");
  });
});

describe("H3: Kürzen an der Satzgrenze, der Schlusssatz bleibt", () => {
  const satz = (n) => `${"Dies ist der ausführliche Grund Nummer ".concat(String(n))} und er ist recht lang geschrieben, damit die Grenze erreicht wird.`;

  it("zu langer Grund plus kurzer Hinweis: Hinweis vollständig, Grund endet an einem Satzende, höchstens 500 Zeichen", async () => {
    const { grundUndHinweis } = await import("../src/lib/fehlertext.js");
    const grund = [1, 2, 3, 4, 5, 6].map(satz).join(" ");
    const hinweis = "Der Schlüssel gilt weiter. Bitte versuche es gleich noch einmal.";
    const r = grundUndHinweis({ fehler: grund, text: hinweis });
    expect(r.length).toBeLessThanOrEqual(500);
    expect(r.endsWith(hinweis)).toBe(true);
    const vorn = r.slice(0, r.length - hinweis.length).trim();
    expect(vorn.endsWith(".")).toBe(true);
    expect(grund.startsWith(vorn)).toBe(true);
  });

  it("ein einzelner zu langer Text: Ende an einem Satzende", async () => {
    const { grundUndHinweis } = await import("../src/lib/fehlertext.js");
    const lang = [1, 2, 3, 4, 5, 6, 7, 8].map(satz).join(" ");
    const r = grundUndHinweis({ fehler: lang });
    expect(r.length).toBeLessThanOrEqual(500);
    expect(r.endsWith(".")).toBe(true);
  });

  it("kurze Paare bleiben unverändert", async () => {
    const { grundUndHinweis } = await import("../src/lib/fehlertext.js");
    expect(grundUndHinweis({ fehler: "A ist so.", text: "Bitte B." })).toBe("A ist so. Bitte B.");
  });
});

describe("Einladung einlösen bei 503: kein Hinweis auf einen Verbindungsabbruch, wenn der Server geantwortet hat", () => {
  const NICHT_LESBAR = "Der Betrieb lässt sich gerade nicht lesen. Bitte später erneut versuchen.";

  it("SP.einladungAnnehmen: 503 mit Satz des Servers trägt die Kennzeichnung; 503 ohne Rumpf und Netzfehler nicht", async () => {
    umgebung({ "POST /api/einladung/annehmen": () => antwortVon(503, { fehler: NICHT_LESBAR }) });
    let SP = await import("../src/speicher.js");
    let e = await SP.einladungAnnehmen("einladung-abc").then(() => null, (x) => x);
    expect(e.message).toBe(NICHT_LESBAR);
    expect(e.erklaert503).toBe(true);
    vi.resetModules();
    umgebung({ "POST /api/einladung/annehmen": () => antwortVon(503, undefined) });
    SP = await import("../src/speicher.js");
    e = await SP.einladungAnnehmen("einladung-abc").then(() => null, (x) => x);
    expect(e.erklaert503).toBeFalsy();
    vi.resetModules();
    umgebung();
    globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
    SP = await import("../src/speicher.js");
    e = await SP.einladungAnnehmen("einladung-abc").then(() => null, (x) => x);
    expect(e.erklaert503).toBeFalsy();
    expect(e.status).toBe(0);
  });

  /** Die Maske ohne Browser: useState hält die Werte der Reihe nach (Einladung, läuft, Fehler, Ergebnis) und merkt sich die Setzer. */
  async function maske(abgelehnt) {
    vi.resetModules();
    const gesetzt = [];
    const werte = ["einladung-abc"];
    vi.doMock("react", async (original) => {
      const R = await original();
      let i = 0;
      return { ...R, useState: (v) => { const nr = i++ % 4; return [nr === 0 && werte.length ? werte[0] : v, (x) => gesetzt.push([nr, x])]; },
        useEffect: () => {}, useRef: (v) => ({ current: v }), useMemo: (f) => f() };
    });
    try {
      const E = await import("../src/ansichten/einladungen.jsx");
      const baum = E.EinladungAnnehmen({ api: { einladungAnnehmen: async () => { throw abgelehnt; } } });
      const knoepfe = [];
      const geh = (k) => { if (!k || typeof k !== "object") return; if (Array.isArray(k)) { k.forEach(geh); return; }
        if (k.type === "button") knoepfe.push(k); geh(k.props && k.props.children); };
      geh(baum);
      await knoepfe[0].props.onClick();
      const f = gesetzt.filter(([nr, x]) => nr === 2 && typeof x === "string");
      return f.length ? f[f.length - 1][1] : null;
    } finally { vi.doUnmock("react"); vi.resetModules(); }
  }

  it("503 mit Satz des Servers: nur dieser Satz", async () => {
    const f = await maske(Object.assign(new Error(NICHT_LESBAR), { status: 503, erklaert503: true }));
    expect(f).toBe(NICHT_LESBAR);
  });

  it("echter Verbindungsabbruch (kein HTTP-Status) und andere Absagen: der alte Hinweis bleibt", async () => {
    const netz = await maske(Object.assign(new Error("Keine Verbindung zum Server."), { status: 0 }));
    expect(netz).toContain("Brach beim Einlösen die Verbindung ab");
    const ohneRumpf = await maske(Object.assign(new Error("Die Antwort vom Server ist nicht angekommen."), { status: 503 }));
    expect(ohneRumpf).toContain("Brach beim Einlösen die Verbindung ab");
    const gone = await maske(Object.assign(new Error("Diese Einladung ist nicht (mehr) gültig."), { status: 410 }));
    expect(gone).toContain("Brach beim Einlösen die Verbindung ab");
  });
});
