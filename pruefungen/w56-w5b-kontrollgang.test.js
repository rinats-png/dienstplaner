/* ==========================================================================
   W56 / W5-b — Wachbuch: Kontrollintervall in der Maske, Kontrollgang-Lücken in der Tagesansicht

   Befund: Der Parameter `kontrollIntervallMinuten` (Registry, Vorgabe 0 = aus, Matrix W5 b) ließ sich nur über
   die Programmschnittstelle setzen, und die vorhandene Erkennung (kontrollgangLuecken, modul-wachbuch.mjs) war
   nirgends angezeigt.

   Soll (dunkel hinter dem Modul wachbuch, das ohne bestätigte Mitbestimmung nie wirkt, G6):
   - Die generische Parametermaske (E6-3) führt das Kontrollintervall; ändern nur org.edit, Typ und Bereich
     (ganze Minuten 0–1440) prüft der Server wie bei den Kontimodellen.
   - Die Tagesansicht zeigt Planung und Leitung (Zugriff „voll“) je Objekt die Lücken zwischen zwei
     Kontrollgängen über dem Intervall — als Hinweis, keine Sperre, kein Personenbezug. Vorgabe 0: nichts.
     Schichtverantwortung und Beschäftigte sehen nur einen Ausschnitt der Einträge und bekommen keinen Hinweis.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PARAMETER_MASKE, parameterFelder, parameterEntwurf } from "../src/module/parameter-pflege.js";
import { WachbuchTagesVoll, kontrollgangHinweise } from "../src/module/wachbuch-ansicht.js";
import { pruefeModulEinstellung } from "../server/lib/branchenmodule.mjs";

const TAG = "2026-11-03";
const MB = { grundlage: "Betriebsvereinbarung Wachbuch 2026", bestaetigtAm: "2026-11-01T08:00:00.000Z", bestaetigtVon: "l1" };
const eintrag = (id, uhrzeit, art = "kontrollgang", objektId = "o1") => [`${id}|${TAG}`, { id, datum: TAG, uhrzeit, objektId, art,
  text: `${art} ${uhrzeit}`, vonId: "a1", erfasst: `${TAG}T07:00:00.000Z`, einheitId: "e1" }];
const betrieb = ({ intervall, an = true, mitbestimmung = MB } = {}) => ({ id: "m1", pakete: ["sicherheit"],
  einheiten: [{ id: "e1", name: "Objekt Nord" }], personen: [{ id: "a1", vorname: "A", nachname: "Eins" }],
  objekte: [{ id: "o1", name: "Lager Nord", einheitId: "e1" }, { id: "o2", name: "Tor Süd", einheitId: "e1" }],
  einstellungen: { branchenmodule: { wachbuch: { an, ...(mitbestimmung ? { mitbestimmung } : {}),
    ...(intervall === undefined ? {} : { parameter: { kontrollIntervallMinuten: intervall } }) } } },
  wachbuch: Object.fromEntries([eintrag("k1", "08:00"), eintrag("k2", "08:45"), eintrag("v1", "09:30", "vorkommnis"),
    eintrag("k3", "10:30"), eintrag("k4", "11:00"), eintrag("x1", "06:00", "kontrollgang", "o2"), eintrag("x2", "06:30", "kontrollgang", "o2")]) });
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("W5-b Maske: Kontrollintervall des Wachbuchs", () => {
  it("die Parametermaske führt das Wachbuch mit einem verständlichen Feldnamen", () => {
    expect(PARAMETER_MASKE).toContain("wachbuch");
    expect(PARAMETER_MASKE).toContain("kontimodelle");
    const f = parameterFelder("wachbuch");
    expect(f.map((x) => x.schluessel)).toEqual(["kontrollIntervallMinuten"]);
    expect(f[0].name).toMatch(/Kontrollgängen.*Minuten/);
  });
  it("Entwurf: ganze Minuten 0–1440, sonst Fehler; geprüft wie am Server; Mitbestimmung bleibt", () => {
    const ok = parameterEntwurf(betrieb(), "wachbuch", { kontrollIntervallMinuten: "60" });
    expect(ok.fehler).toBeUndefined();
    expect(ok.branchenmodule.wachbuch).toMatchObject({ an: true, mitbestimmung: MB, parameter: { kontrollIntervallMinuten: 60 } });
    expect(pruefeModulEinstellung("wachbuch", ok.branchenmodule.wachbuch)).toBeNull();
    expect(parameterEntwurf(betrieb(), "wachbuch", { kontrollIntervallMinuten: "1,5" }).fehler).toBeTruthy();
    expect(parameterEntwurf(betrieb(), "wachbuch", { kontrollIntervallMinuten: "-5" }).fehler).toBeTruthy();
    expect(parameterEntwurf(betrieb(), "wachbuch", { kontrollIntervallMinuten: "2000" }).fehler).toBeTruthy();
    expect(parameterEntwurf(betrieb({ an: false }), "wachbuch", { kontrollIntervallMinuten: "60" }).fehler).toMatch(/nicht eingeschaltet/);
  });
});

describe("W5-b Tagesansicht: Lücken zwischen Kontrollgängen als Hinweis", () => {
  it("kontrollgangHinweise: je Objekt die Lücken über dem Intervall; andere Arten zählen nicht", () => {
    expect(kontrollgangHinweise(betrieb({ intervall: 60 }), { objektId: "o1", datum: TAG, zugriff: "voll" }))
      .toEqual([{ von: "08:45", bis: "10:30", minuten: 105 }]);
    expect(kontrollgangHinweise(betrieb({ intervall: 60 }), { objektId: "o2", datum: TAG, zugriff: "voll" })).toEqual([]);
  });
  it("Vorgabe 0 oder kein Wert: aus; Modul ohne Mitbestimmung oder aus: aus; nicht „voll“: aus", () => {
    expect(kontrollgangHinweise(betrieb(), { objektId: "o1", datum: TAG, zugriff: "voll" })).toEqual([]);
    expect(kontrollgangHinweise(betrieb({ intervall: 0 }), { objektId: "o1", datum: TAG, zugriff: "voll" })).toEqual([]);
    expect(kontrollgangHinweise(betrieb({ intervall: 60, mitbestimmung: null }), { objektId: "o1", datum: TAG, zugriff: "voll" })).toEqual([]);
    expect(kontrollgangHinweise(betrieb({ intervall: 60, an: false }), { objektId: "o1", datum: TAG, zugriff: "voll" })).toEqual([]);
    for (const z of ["einheit", "eigene", "keiner"])
      expect(kontrollgangHinweise(betrieb({ intervall: 60 }), { objektId: "o1", datum: TAG, zugriff: z })).toEqual([]);
  });
  it("die Ansicht nennt die Lücke mit Zeiten und eingestelltem Intervall, ohne Namen; ohne Intervall kein Hinweis", () => {
    const t = text(h(WachbuchTagesVoll, { m: betrieb({ intervall: 60 }), datum: TAG, zugriff: "voll" }));
    expect(t).toContain("Kontrollgang-Lücke 08:45–10:30 (105 min; eingestellt höchstens 60 min)");
    expect(t.match(/Kontrollgang-Lücke/g)).toHaveLength(1);
    const html = renderToStaticMarkup(h(WachbuchTagesVoll, { m: betrieb({ intervall: 60 }), datum: TAG, zugriff: "voll" }));
    expect(html).toMatch(/role="note"[^>]*>[^<]*Kontrollgang-Lücke/);
    expect(text(h(WachbuchTagesVoll, { m: betrieb(), datum: TAG, zugriff: "voll" }))).not.toContain("Kontrollgang-Lücke");
    expect(text(h(WachbuchTagesVoll, { m: betrieb({ intervall: 60 }), datum: TAG, zugriff: "einheit", eigeneEinheit: "e1" }))).not.toContain("Kontrollgang-Lücke");
  });
});
