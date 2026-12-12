/* ==========================================================================
   E-16 Oberfläche (Auftrag Koordination 2026-12-03, Zweig w6b/zweifaktor-ui)

   1. Einladungsmaske der Leitung: Knopf „Code für den zweiten Faktor ausstellen“
      (POST /api/einladung/faktorcode, frische Bestätigung wie beim Einladen). Der
      Code erscheint genau einmal. Die eigene Person steht nicht zur Wahl (der Server
      weist sie ohnehin ab, Review W10 M-7).
   2. Gerätewechsel am Konto (zweifaktorAktion wechsel-beginnen / wechsel-bestaetigen)
      für eine Kontositzung mit bestandenem Faktor: Passwort und aktueller Code, dann
      der erste Code aus der neuen App, dann die neuen Wiederherstellungscodes einmal;
      danach neu anmelden.
   3. Klarer Einrichtungsweg bei `zweifaktor: "einrichten"`: einrichten (mit dem Code
      der Leitung bzw. des Betreibers) oder, wenn schon eingerichtet, mit Code neu anmelden.

   Ohne Browser: Aufrufe mit einer Attrappe von fetch, Masken als statisches Markup,
   Verdrahtung im Quelltext.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const P_AN = "/api/account/anmelden";
const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const attrappe = (status, rumpf) => {
  const aufrufe = [];
  const f = async (url, o) => { aufrufe.push({ url, o }); return { status, ok: status >= 200 && status < 300, json: async () => rumpf }; };
  return { f, aufrufe };
};

let K, KJ, V, SP;
beforeAll(async () => {
  K = await import("../src/lib/konto-api.js");
  KJ = await import("../src/konto.jsx");
  V = await import("../src/ansichten/einladungen.jsx");
  SP = await import("../src/speicher.js");
}, 60000);

describe("1. Code für den zweiten Faktor in der Einladungsmaske", () => {
  const echt = globalThis.fetch;
  afterEach(() => { globalThis.fetch = echt; });

  it("faktorcodeAusstellen: POST /api/einladung/faktorcode mit Person und Bestätigung; 403 trägt die verlangte Bestätigung", async () => {
    const a = attrappe(200, { ok: true, code: "ABCD-EFGH-JKLM", bis: 1, person: { id: "p1", name: "X" }, rolle: "planer" });
    globalThis.fetch = a.f;
    expect((await SP.faktorcodeAusstellen("p1", { zweifaktor: "123456" })).code).toBe("ABCD-EFGH-JKLM");
    expect(a.aufrufe[0].url).toBe("/api/einladung/faktorcode");
    expect(a.aufrufe[0].o.method).toBe("POST");
    expect(JSON.parse(a.aufrufe[0].o.body)).toEqual({ personId: "p1", bestaetigung: { zweifaktor: "123456" } });
    globalThis.fetch = attrappe(403, { fehler: "Bitte bestätigen.", bestaetigung: "zweifaktor" }).f;
    const e = await SP.faktorcodeAusstellen("p1").catch((x) => x);
    expect([e.status, e.bestaetigung, e.message]).toEqual([403, "zweifaktor", "Bitte bestätigen."]);
  });

  it("die Maske bietet den Knopf neben „Einladung ausstellen“ an; die eigene Person steht nicht zur Wahl", () => {
    const sitz = { person: { id: "l1", rolle: "leitung" }, mandant: { personen: [
      { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung" },
      { id: "p1", vorname: "Paul", nachname: "Plan", rolle: "planer" }] } };
    const html = renderToStaticMarkup(h(V.Einladungen, { sitz, api: {} }));
    expect(html).toContain("Einladung ausstellen");
    expect(html).toContain("Code für den zweiten Faktor ausstellen");
    expect(html).toContain("Paul Plan");
    expect(html).not.toContain("Lea Leitung");
  });

  it("das Ergebnis zeigt den Code einmal, mit Frist und dem Hinweis auf Adresse und Passwort", () => {
    const html = renderToStaticMarkup(h(V.FaktorcodeErgebnis, { ergebnis: { code: "ABCD-EFGH-JKLM",
      bis: Date.UTC(2026, 11, 6, 10, 0), person: { name: "Paul Plan" }, rolle: "planer" } }));
    expect(html).toContain("data-faktorcode");
    expect(html).toContain("ABCD-EFGH-JKLM");
    expect(html).toContain("Paul Plan");
    expect(html).toMatch(/nur jetzt/);
    expect(html).toMatch(/Passwort/);
  });

  it("Quelltext: derselbe Bestätigungsweg (B1) wie beim Einladen, Code nur im Zustand der Maske", () => {
    const q = lies("src/ansichten/einladungen.jsx");
    expect(q).toContain("api.faktorcodeAusstellen(wahl, best)");
    expect(q).not.toMatch(/localStorage|sessionStorage/);
  });
});

describe("2. Gerätewechsel am Konto", () => {
  it("faktorWechselBeginnen / faktorWechselBestaetigen: POST /api/account/anmelden, Ausweis nur im Rumpf", async () => {
    const a = attrappe(200, { ok: true, geheimnis: "G", otpauth: "otpauth://totp/x" });
    expect((await K.faktorWechselBeginnen("e@x.example", "pw", "123456", a.f)).geheimnis).toBe("G");
    expect(a.aufrufe[0].url).toBe(P_AN);
    expect(JSON.parse(a.aufrufe[0].o.body)).toEqual({ email: "e@x.example", passwort: "pw",
      zweifaktorAktion: "wechsel-beginnen", zweifaktor: "123456" });
    const b = attrappe(200, { ok: true, wiederherstellung: ["W1"], gewechselt: true });
    expect((await K.faktorWechselBestaetigen("e@x.example", "pw", "654321", b.f)).wiederherstellung).toEqual(["W1"]);
    expect(JSON.parse(b.aufrufe[0].o.body)).toEqual({ email: "e@x.example", passwort: "pw",
      zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: "654321" });
  });

  it("zu: ein Verweis; offen: Passwort und aktueller Code aus der App", () => {
    expect(renderToStaticMarkup(h(KJ.GeraetWechseln, { email: "e@x.example", api: {} })))
      .toContain("Gerät für den zweiten Faktor wechseln");
    const offen = renderToStaticMarkup(h(KJ.GeraetWechseln, { email: "e@x.example", api: {}, offenVorgabe: true }));
    expect(offen).toContain("data-konto-wechsel");
    expect(offen).toContain('id="konto-wechsel-passwort"');
    expect(offen).toContain('id="konto-wechsel-code"');
    expect(offen).toMatch(/altes Gerät|bisherige Gerät/);
  });

  it("Quelltext: nur mit Faktor-Sitzung; neues Geheimnis, erster Code der neuen App, Codes einmal, danach neu anmelden", () => {
    const q = lies("src/konto.jsx");
    expect(q).toContain("{stand.zweifaktor && <GeraetWechseln");
    expect(q).toContain("api.faktorWechselBeginnen(email, passwort, appCode.trim())");
    expect(q).toContain("api.faktorWechselBestaetigen(email, passwort, neuCode.trim())");
    const teil = q.slice(q.indexOf("export function GeraetWechseln"));
    expect(teil).toContain("data-konto-wechsel-geheimnis");   // Kennzeichen am Schlüssel (Nr. 47: Baustein FaktorSchluessel)
    expect(teil).toContain("<FaktorSchluessel");
    expect(teil).toContain("Ich habe die neuen Wiederherstellungscodes sicher abgelegt.");
    expect(teil).toContain("onFertig");
  });
});

describe("3. Einrichtungsweg bei zweifaktor: \"einrichten\"", () => {
  it("die Antwort trägt `zweifaktor` bis in die Oberfläche (betriebOeffnen)", async () => {
    const a = attrappe(403, { ok: false, fehler: "zweifaktor-pflicht", zweifaktor: "einrichten", hinweis: "Pflicht." });
    const e = await K.betriebOeffnen("r1", a.f).catch((x) => x);
    expect([e.status, e.fehler, e.zweifaktor, e.message]).toEqual([403, "zweifaktor-pflicht", "einrichten", "Pflicht."]);
  });

  it("die Maske nennt beide Wege: einrichten mit dem Ersteinrichtungscode — oder schon eingerichtet: mit Code anmelden", () => {
    const html = renderToStaticMarkup(h(KJ.EinrichtungsWeg, { onEinrichten: () => {}, onAnmelden: () => {} }));
    expect(html).toContain("data-konto-einrichtungsweg");
    expect(html).toContain("data-konto-faktor-start");
    expect(html).toContain("Zweiten Faktor einrichten");
    expect(html).toMatch(/Ersteinrichtungscode/);
    expect(html).toMatch(/Organisationsleitung/);
    expect(html).toMatch(/Betreiber/);
    expect(html).toContain("data-konto-faktor-neu-anmelden");
  });

  it("Quelltext: `einrichten` öffnet den Weg; „schon eingerichtet“ führt zur Anmeldung mit offenem Codefeld", () => {
    const q = lies("src/konto.jsx");
    expect(q).toContain('x.zweifaktor === "einrichten"');
    expect(q).toContain("<EinrichtungsWeg");
    const neu = q.slice(q.indexOf("const neuMitCode"), q.indexOf("const neuMitCode") + 300);
    expect(neu).toContain('setZf("")');
    expect(neu).toContain('setStand({ art: "maske" })');
  });
});

describe("4. Übergebener Faktor (Entscheidung 4, Option A): Anmeldung führt direkt zum Gerätewechsel", () => {
  it("die Antwort zweifaktor: \"wechseln\" kommt an (anmelden)", async () => {
    const a = attrappe(403, { ok: false, fehler: "zweifaktor", zweifaktor: "wechseln", hinweis: "Bitte wechseln." });
    const e = await K.anmelden("e@x.example", "pw", "123456", a.f).catch((x) => x);
    expect([e.status, e.zweifaktor, e.message]).toEqual([403, "wechseln", "Bitte wechseln."]);
  });

  it("Quelltext: „wechseln“ öffnet den Gerätewechsel ohne Sitzung, mit der Adresse aus der Maske", () => {
    const q = lies("src/konto.jsx");
    expect(q).toContain('if (x.zweifaktor === "wechseln") setWechselPflicht(true);');
    expect(q).toMatch(/wechselPflicht && <GeraetWechseln F=\{F\} api=\{api\} email=\{email\.trim\(\)\} offenVorgabe/);
    const teil = q.slice(q.indexOf("export function GeraetWechseln"));
    expect(teil).toMatch(/nächsten Code/);
  });
});

describe("Review W14 zu dbc39e5a: L-3 Faktorcode nicht stehen lassen, L-4 Wechsel gilt trotz Sitzungsfehler", () => {
  it("L-3: „Code verbergen“ am Ergebnis; Personenwechsel leert den Code (Zustand nur in der Maske)", () => {
    const html = renderToStaticMarkup(h(V.FaktorcodeErgebnis, { ergebnis: { code: "ABCD-EFGH-JKLM", bis: 1,
      person: { name: "Paul Plan" }, rolle: "planer" }, onVerbergen: () => {} }));
    expect(html).toContain("Code verbergen");
    expect(html).toContain("data-faktorcode-verbergen");
    const q = lies("src/ansichten/einladungen.jsx");
    expect(q).toContain("onChange={(e) => { setWahl(e.target.value); setFaktorcode(null); setZweit(null); }}");
    expect(q).toContain("<FaktorcodeErgebnis ergebnis={faktorcode} onVerbergen={() => setFaktorcode(null)} />");
    expect(q).toContain("useEffect(() => () => setFaktorcode(null), [])");
  });

  it("L-4: Antwort trägt `gewechselt`, wenn der Wechsel galt, aber Sitzungen/Epoche scheiterten", async () => {
    const a = attrappe(503, { ok: false, fehler: "nicht-moeglich", zweifaktor: "nicht-pruefbar", gewechselt: true, hinweis: "x" });
    const e = await K.faktorWechselBestaetigen("e@x.example", "pw", "123456", a.f).catch((x) => x);
    expect([e.status, e.gewechselt]).toEqual([503, true]);
    const s = lies("server/funktionen/anmeldung.mjs");
    expect(s).toMatch(/if \(g === "sitzungen"\)[\s\S]{0,400}gewechselt: true/);
  });

  it("L-4: die Maske schließt dann direkt mit „Gerät gewechselt; bitte neu anmelden und danach neue Wiederherstellungscodes erzeugen“", () => {
    const q = lies("src/konto.jsx");
    const teil = q.slice(q.indexOf("export function GeraetWechseln"));
    expect(teil).toContain("if (x && x.gewechselt === true) { onFertig(WECHSEL_OHNE_CODES); return; }");
    expect(q).toContain('const WECHSEL_OHNE_CODES = "Gerät gewechselt; bitte neu anmelden und danach neue Wiederherstellungscodes erzeugen."');
    expect(q).toMatch(/onFertig=\{\(t\) => faktorFertig\(t \|\|/);
  });
});
