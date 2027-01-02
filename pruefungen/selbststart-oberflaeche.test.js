/* ==========================================================================
   SELBSTSTART-1 (Option B): Oberfläche der öffentlichen Anlage — Angebot, Zustimmung, Barrierefreiheit

   Geprüft ohne Browser (react-dom/server) und ohne Netz (Attrappen für fetch):
   - Der Stand der eingebauten Rechtstexte stimmt mit rechtliches/*.md überein (Prüfsumme); wer einen Text ändert,
     erzeugt bewusst einen neuen Stand. Pflichttexte: dieselben wie im Server.
   - Die Registrierung wird nur angeboten, wenn der Server sie anbietet: ohne Antwort, bei 404, Fehler und Netzausfall
     gibt es weder Verweis noch Formular (KontoEinstieg).
   - Solange ein Pflichttext Platzhalter oder den Entwurfsstatus trägt, zeigt das Formular keine Eingabe; ebenso bei
     abweichendem Stand.
   - Das Zustimmungsfeld ist bedienbar: Kästchen mit Beschriftung (for/id), Pflichtkennzeichen, Texte lesbar über
     Schaltflächen, Fehler als Hinweis mit Verknüpfung.
   Browserläufe der Anlage (Playwright) laufen nur isoliert (werkzeug/isoliert.sh) und stehen nicht in dieser Datei.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as K from "../src/lib/konto-api.js";
import { RECHTSTEXT_REVISION, RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_STAND, RECHTSTEXTE_PFLICHT } from "../src/lib/rechtstext-stand.js";
import { RECHTSTEXTE, ALLE_RECHTSTEXTE } from "../src/rechtstexte.jsx";
import { Registrieren, KontoEinstieg, EinwilligungFeld, rechtstexteFreigegeben, selbststartBereit, selbststartEinwilligung, EINWILLIGUNG_FEHLT } from "../src/konto.jsx";
import { RECHTSTEXTE_PFLICHT as SERVER_PFLICHT, FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";

const quelle = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const html = (el) => renderToStaticMarkup(el);
const attrappe = (status, rumpf, werfen = false) => {
  const aufrufe = [];
  const f = async (url, o) => { aufrufe.push({ url, o }); if (werfen) throw new TypeError("Failed to fetch"); return { status, json: async () => rumpf }; };
  return { f, aufrufe };
};
/** Texte ohne Platzhalter: so sehen freigegebene Texte aus. */
/* D-01 (Variante A): Angezeigt werden nur Impressum und Datenschutz; die AGB bleiben Entwurf und sind daher nicht in RECHTSTEXTE.
   Die Freigabelogik wird gegen die vollständige Sammlung geprüft (alle Texte sauber), die heutige Sperre gegen RECHTSTEXTE. */
const FREI = ALLE_RECHTSTEXTE.map((t) => ({ ...t, text: "Sauberer Text ohne offene Angaben." }));

describe("Stand der eingebauten Rechtstexte", () => {
  it("die Prüfsumme gehört zu den fünf ausgespielten Texten in der Reihenfolge der Anwendung", () => {
    const dateien = { impressum: "impressum", datenschutz: "datenschutz", agb: "agb", avv: "auftragsverarbeitung", vvz: "verarbeitungsverzeichnis" };
    const h = createHash("sha256");
    for (const t of RECHTSTEXTE) h.update(readFileSync(new URL(`../rechtliches/${dateien[t.id]}.md`, import.meta.url), "utf8"));
    expect(h.digest("hex").slice(0, 8),
      "Ein Rechtstext wurde geändert: RECHTSTEXT_PRUEFSUMME (und bei neuer Fassung die Revision) in src/lib/rechtstext-stand.js nachziehen. "
      + "Der Betreiber trägt FREIGEGEBENER_STAND erst nach der rechtlichen Freigabe ein.").toBe(RECHTSTEXT_PRUEFSUMME);
    expect(RECHTSTEXT_STAND).toBe(`${RECHTSTEXT_REVISION}-${RECHTSTEXT_PRUEFSUMME}`);
    expect(RECHTSTEXT_STAND).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/);   // so, wie der Server den Stand liest
  });

  it("Freigabe im Code nur mit dem Stand der eingebauten Texte und nur mit freien Pflichttexten", () => {
    /* Heute null (Entscheidung 11.12.2026). Wer die rechtliche Freigabe einträgt, trägt hier denselben Stand ein — und die
       Pflichttexte müssen dann frei von Platzhaltern und Entwurfsstatus sein, sonst bleibt dieser Test rot. */
    if (FREIGEGEBENER_STAND === null) return;
    expect(FREIGEGEBENER_STAND).toBe(RECHTSTEXT_STAND);
    expect(rechtstexteFreigegeben()).toBe(true);
  });

  it("Pflichttexte in Oberfläche und Server gleich, und beide gibt es als Rechtstext", () => {
    expect([...RECHTSTEXTE_PFLICHT]).toEqual([...SERVER_PFLICHT]);
    for (const id of RECHTSTEXTE_PFLICHT) expect(ALLE_RECHTSTEXTE.some((t) => t.id === id), id).toBe(true);
  });

  it("Freigabeprüfung: Entwurf, Platzhalter und fehlende Texte sperren; nur saubere Pflichttexte geben frei", () => {
    expect(rechtstexteFreigegeben(FREI)).toBe(true);
    const mit = (id, text) => FREI.map((t) => (t.id === id ? { ...t, text } : t));
    for (const id of RECHTSTEXTE_PFLICHT) {
      expect(rechtstexteFreigegeben(mit(id, "Status: ENTWURF — nicht veröffentlichen"))).toBe(false);
      expect(rechtstexteFreigegeben(mit(id, "Anbieter [ZU_KLAEREN: Firma]"))).toBe(false);
      expect(rechtstexteFreigegeben(mit(id, "Anbieter [OFFEN: USt-Status]"))).toBe(false);
      expect(rechtstexteFreigegeben(mit(id, "Anbieter [BEISPIEL-FIRMA]"))).toBe(false);
      expect(rechtstexteFreigegeben(mit(id, ""))).toBe(false);
      expect(rechtstexteFreigegeben(FREI.filter((t) => t.id !== id))).toBe(false);
    }
    /* Ein Platzhalter in einem NICHT verlangten Text sperrt nicht (z. B. Verarbeitungsverzeichnis). */
    expect(rechtstexteFreigegeben(mit("vvz", "[ZU_KLAEREN: x]"))).toBe(true);
  });
});

describe("konto-api: Angebot und Zustimmung", () => {
  it("registrierungAngebot: nur 200 mit ok:true und Stand gilt; alles andere heißt null (kein Angebot)", async () => {
    const gut = attrappe(200, { ok: true, rechtstextStand: "R3-x", rechtstexte: ["agb", "datenschutz", 5] });
    expect(await K.registrierungAngebot(gut.f)).toEqual({ rechtstextStand: "R3-x", rechtstexte: ["agb", "datenschutz"] });
    expect(gut.aufrufe[0].url).toBe("/api/registrierung/angebot");
    expect(gut.aufrufe[0].o.method).toBe("GET");
    expect(gut.aufrufe[0].o.body).toBeUndefined();
    for (const [status, rumpf] of [[404, { ok: false, fehler: "nicht-verfuegbar" }], [500, {}], [200, {}], [200, { ok: true }],
      [200, { ok: false, rechtstextStand: "R3" }], [200, { ok: true, rechtstextStand: 3 }], [200, null]])
      expect(await K.registrierungAngebot(attrappe(status, rumpf).f), JSON.stringify([status, rumpf])).toBeNull();
    expect(await K.registrierungAngebot(attrappe(0, null, true).f)).toBeNull();
  });

  it("registrieren sendet die Zustimmung mit, wenn sie da ist, und sonst nichts Zusätzliches", async () => {
    const a = attrappe(200, { ok: true, hinweis: "unterwegs" });
    await K.registrieren({ email: "a@b.example", vorname: "V", nachname: "N", betriebsname: "Betrieb",
      einwilligung: { stand: RECHTSTEXT_STAND, texte: [...RECHTSTEXTE_PFLICHT] } }, a.f);
    expect(JSON.parse(a.aufrufe[0].o.body)).toEqual({ email: "a@b.example", vorname: "V", nachname: "N", betriebsname: "Betrieb",
      einwilligung: { stand: RECHTSTEXT_STAND, texte: ["agb", "datenschutz"] } });
    const b = attrappe(200, { ok: true });
    await K.registrieren({ email: "a@b.example", vorname: "V", nachname: "N", betriebsname: "Betrieb" }, b.f);
    expect(Object.keys(JSON.parse(b.aufrufe[0].o.body)).sort()).toEqual(["betriebsname", "email", "nachname", "vorname"]);
  });

  it("Absage wegen der Zustimmung: der Text des Servers kommt beim Menschen an", async () => {
    const a = attrappe(409, { ok: false, fehler: "einwilligung", hinweis: "Die Rechtstexte wurden aktualisiert. Bitte lade die Seite neu und lies sie noch einmal." });
    await expect(K.registrieren({ email: "a@b.example" }, a.f)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/aktualisiert/) });
  });
});

describe("EinwilligungFeld (Barrierefreiheit)", () => {
  const feld = (o = {}) => html(React.createElement(EinwilligungFeld, { id: "t", angenommen: false, onAendern() {}, onLesen() {}, ...o }));

  it("Kästchen mit verknüpfter Beschriftung, Pflichtkennzeichen und ausreichender Größe", () => {
    const h = feld();
    expect(h).toMatch(/<input id="t" type="checkbox"/);
    expect(h).toContain('aria-required="true"');
    expect(h).toMatch(/<label for="t"[^>]*>Ich akzeptiere die Allgemeinen Geschäftsbedingungen und habe die Datenschutzerklärung zur Kenntnis genommen\./);
    expect(h).toMatch(/width:20px;height:20px/);
    expect(h).not.toContain("aria-invalid");
  });

  it("die Texte lassen sich lesen: je Pflichttext eine Schaltfläche (Typ button), kein Absenden", () => {
    const h = feld();
    const knoepfe = [...h.matchAll(/<button type="button"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    expect(knoepfe).toEqual(["Allgemeine Geschäftsbedingungen lesen", "Datenschutzerklärung lesen"]);
    expect(h).not.toMatch(/<a /);
  });

  it("Fehler: als Hinweis (role=alert), mit dem Kästchen verknüpft und als ungültig gekennzeichnet", () => {
    const h = feld({ fehler: "Bitte bestätige." });
    expect(h).toContain('id="t-fehler"');
    expect(h).toMatch(/role="alert"[^>]*>Bitte bestätige\.</);
    expect(h).toContain('aria-describedby="t-fehler"');
    expect(h).toContain('aria-invalid="true"');
  });

  it("angenommen: Kästchen gesetzt", () => {
    expect(feld({ angenommen: true })).toMatch(/<input id="t" type="checkbox"[^>]* checked=""/);
    expect(feld({ angenommen: false })).not.toMatch(/<input id="t"[^>]* checked/);
  });
});

describe("Registrieren: Formular nur mit freigegebenen, passenden Texten", () => {
  const angebot = { rechtstextStand: RECHTSTEXT_STAND, rechtstexte: ["agb", "datenschutz"] };
  const form = (o) => html(React.createElement(Registrieren, { onAnmelden() {}, ...o }));

  it("freigegebene Texte und passender Stand: Formular mit Zustimmungsfeld, Absenden gesperrt bis alles da ist", () => {
    const h = form({ angebot, texte: FREI });
    expect(h).toContain('id="reg-einwilligung"');
    expect(h).toContain('id="reg-email"');
    expect(h).toMatch(/<button type="submit" disabled=""[^>]*>Registrieren</);
  });

  it("heutige Texte sind Entwürfe: keine Eingabe, nur der Hinweis — auch mit passendem Stand", () => {
    const h = form({ angebot });
    expect(rechtstexteFreigegeben()).toBe(rechtstexteFreigegeben(RECHTSTEXTE));
    if (!rechtstexteFreigegeben()) {
      expect(h).not.toContain("<form");
      expect(h).toContain("erst möglich, wenn die Rechtstexte freigegeben sind");
    }
  });

  it("Stand des Servers weicht ab oder fehlt: keine Eingabe, Hinweis zum Neuladen", () => {
    for (const a of [{ rechtstextStand: "anderer-stand", rechtstexte: [] }, null, undefined]) {
      const h = form({ angebot: a, texte: FREI });
      expect(h, JSON.stringify(a)).not.toContain("<form");
      expect(h).not.toContain("reg-email");
      expect(h).toContain("derzeit nicht verfügbar");
    }
  });
});

describe("KontoEinstieg: kein Verweis auf die Registrierung ohne Angebot des Servers", () => {
  /* react-dom/server führt keine Effekte aus: Das ist der Zustand vor der Antwort des Servers — und der Zustand, in dem
     bei geschlossener Anlage nie etwas anderes erscheint. */
  const einstieg = (o = {}) => html(React.createElement(KontoEinstieg, { api: K, ...o }));

  it("Ausgangszustand: Anmelden ja, Registrieren nein", () => {
    const h = einstieg();
    expect(h).toContain("Mit E-Mail und Passwort anmelden");
    expect(h).not.toContain("Konto registrieren");
    expect(h).not.toContain("Registrieren");
  });

  it("start=registrieren öffnet ohne Angebot nichts (kein Formular über die Adresse)", () => {
    const h = einstieg({ start: "registrieren" });
    expect(h).not.toContain("reg-email");
    expect(h).not.toContain("Konto registrieren");
  });

  it("start=anmelden zeigt das Anmeldeformular und keinen Verweis auf die Registrierung", () => {
    const h = einstieg({ start: "anmelden" });
    expect(h).toContain("Mit E-Mail anmelden");
    expect(h).not.toContain("Noch kein Konto? Registrieren");
  });

  it("Quelltext: der Verweis hängt am Angebot, der Weg ohne Funktion registrierungAngebot ist geschlossen", () => {
    const q = quelle("../src/konto.jsx");
    expect(q).toMatch(/const mitRegistrierung = !!angebot;/);
    expect(q).toMatch(/\{mitRegistrierung && \(\s*<button[^>]*onClick=\{\(\) => setModus\("registrieren"\)\}/);
    expect(q).toContain('typeof api.registrierungAngebot === "function"');
  });
});

/* ----- Die Selbststart-Maske der Startseite (src/main.jsx): Angebot, Zustimmung, Stand ----- */
describe("Selbststart-Maske (src/main.jsx)", () => {
  const main = quelle("../src/main.jsx");
  const von = main.indexOf("function SelbstStarten(");
  const maske = main.slice(von, main.indexOf("\nfunction ", von + 10));
  const preise = main.slice(main.indexOf("function Preise("), von);

  it("selbststartBereit: nur mit Angebot des Servers, passendem Stand und freien Pflichttexten", () => {
    const stand = { rechtstextStand: RECHTSTEXT_STAND };
    expect(selbststartBereit(stand, FREI)).toBe(true);
    expect(selbststartBereit({ ...stand, personengebunden: true }, FREI)).toBe(true);
    for (const kein of [null, undefined, "", 0, [], {}, { rechtstextStand: "R9-fremd" }, { rechtstextStand: null }, { personengebunden: true }])
      expect(selbststartBereit(kein, FREI), JSON.stringify(kein)).toBe(false);
    expect(selbststartBereit(stand, RECHTSTEXTE), "heutige Texte sind Entwurf: zu").toBe(rechtstexteFreigegeben(RECHTSTEXTE));
    expect(selbststartBereit(stand, FREI.map((t) => (t.id === "agb" ? { ...t, text: "Der Preis beträgt [ZU_KLAEREN Betrag] Euro." } : t)))).toBe(false);
  });

  it("die Zustimmung trägt den eingebauten Stand und genau die Pflichttexte", () => {
    expect(selbststartEinwilligung()).toEqual({ stand: RECHTSTEXT_STAND, texte: ["agb", "datenschutz"] });
    expect(selbststartEinwilligung().texte).not.toBe(RECHTSTEXTE_PFLICHT);   // eine Kopie
  });

  it("SelbstStarten sendet die Zustimmung, zeigt das Feld und sperrt Absenden ohne Zustimmung und ohne Angebot", () => {
    expect(maske).toContain("einwilligung: selbststartEinwilligung()");
    expect(maske).toContain("<EinwilligungFeld");
    expect(maske).toMatch(/onLesen=\{setRecht\}/);
    expect(maske).toMatch(/if \(!name\.trim\(\) \|\| !branche \|\| laeuft \|\| !bereit\) return;/);
    /* Ohne Zustimmung: nichts geht hinaus, der Hinweis steht sichtbar am Feld (aria-describedby über `fehler`). */
    expect(maske).toMatch(/if \(!angenommen\) \{ setEinwFehler\(EINWILLIGUNG_FEHLT\); return; \}[\s\S]*fetch\("\/starten"/);
    expect(maske).toMatch(/fehler=\{einwFehler\}/);
    expect(maske).toContain("const bereit = selbststartBereit(modus);");
    expect(maske).toMatch(/\{!bereit \? \(\s*<Hinweis/);
    expect(maske).toContain('fetch("/starten/modus")');
  });

  it("Knopf „Selbst starten“ und „Betrieb anlegen und testen“ erscheinen nur, wenn der Server den Selbststart anbietet", () => {
    expect(main).toMatch(/\{!begruessung && !verifizieren && \(selbstOffen \? \([\s\S]{0,700}setSelbst\(true\)/);
    expect(main).toContain("onStarten={selbstOffen ? () => { setPreise(false); setSelbst(true); } : null}");
    expect(main).toContain("setSelbstOffen(selbststartBereit(d))");
    expect(preise).toMatch(/\{onStarten && \(<>\s*<button onClick=\{onStarten\}/);
    /* Es gibt keinen anderen Weg in die Maske. */
    expect([...main.matchAll(/setSelbst\(true\)/g)]).toHaveLength(2);
  });

  it("Registrieren: ohne Zustimmung geht nichts hinaus, der Hinweis steht am Feld; der Text gleicht dem des Servers", async () => {
    const q = quelle("../src/konto.jsx");
    expect(q).toMatch(/if \(!angenommen\) \{ setFehler\(null\); setEinwFehler\(EINWILLIGUNG_FEHLT\); return; \}\s*setLaeuft\(true\)/);
    expect(q).toMatch(/fehler=\{einwFehler\}/);
    const h = html(React.createElement(EinwilligungFeld, { id: "t", angenommen: false, onAendern() {}, onLesen() {}, fehler: EINWILLIGUNG_FEHLT }));
    expect(h).toContain('role="alert"');
    expect(h).toContain('aria-describedby="t-fehler"');
    expect(h).toContain("Allgemeinen Geschäftsbedingungen");
    const { EINWILLIGUNG_HINWEISE } = await import("../server/lib/einwilligung.mjs");
    /* Dieselbe Aussage wie der Hinweis des Servers (Schluss „und sie annimmst“ statt „und die Bedingungen annimmst“). */
    expect(EINWILLIGUNG_FEHLT).toBe(EINWILLIGUNG_HINWEISE.fehlt.replace("und die Bedingungen annimmst", "und sie annimmst"));
  });

  it("Pin: ist ein Rechtstextstand freigegeben, sendet die Maske die Zustimmung zu genau diesem Stand", () => {
    if (FREIGEGEBENER_STAND === null) return;   // heute zu (Entscheidung 11.12.2026); der Pin greift erst mit der Freigabe
    expect(FREIGEGEBENER_STAND).toBe(RECHTSTEXT_STAND);
    expect(maske).toContain("einwilligung: selbststartEinwilligung()");
    expect(maske).toContain("<EinwilligungFeld");
    expect(selbststartBereit({ rechtstextStand: FREIGEGEBENER_STAND })).toBe(true);
  });
});
