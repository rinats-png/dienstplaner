/* L-P2-07 / L-P3-01 / L-P3-04: Regressionstests für Website-Rechner (website/build.py)
   und App-Rechner (src/ansichten/mandantenrechner.jsx) auf Basis von PREISARCHITEKTUR 2027 (2026-12-21). */
import { describe, it, expect } from "vitest";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, WEBSITE_QUELLE } from "../e2e/website.mjs";
import {
  AKTUELLE_PREISVERSION,
  jahresVorauszahlungBerechnen,
  paketPosten,
  preisRechnen,
  preisversion,
  zuCent,
} from "../server/lib/preise.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { paketeAngebot } from "../src/stufen.js";
import { Mandantenrechner, paketPostenText } from "../src/ansichten/mandantenrechner.jsx";

const WURZEL = resolve(import.meta.dirname, "..");
const MODUS = bauModus(pythonFinden());
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

function rechnerAusSiteJs(wurzel) {
  const js = readFileSync(join(wurzel, "assets", "site.js"), "utf8");
  const a = js.indexOf("  var STUFEN = ");
  const b = js.indexOf('  var form = document.getElementById("preisrechner");');
  expect(a, "STUFEN-Block in site.js").toBeGreaterThanOrEqual(0);
  expect(b, "Formular-Start in site.js").toBeGreaterThan(a);
  return {
    js,
    R: new Function(`${js.slice(a, b)}\nreturn {STUFEN, passendeStufe, preisFuer};`)(),
  };
}

describe("L-P2-07: Website-Rechner (Add-ons, Jahresrabatt, Betriebsleiter-Formulierung)", () => {
  bauprobe("preise.html enthält Add-on-Checkboxen (Branding, Spezialberichte, SSO), nicht dediziert, und gesperrten Priority-Support", { timeout: 20000 }, () => {
    const w = websiteBauen(pythonFinden());
    try {
      const html = readFileSync(join(w, "preise.html"), "utf8");
      expect(html).toContain('name="addon" value="branding" data-preis="49"');
      expect(html).toContain('name="addon" value="spezialberichte" data-preis="49"');
      expect(html).toContain('name="addon" value="sso" data-preis="99" data-ab="1"');
      expect(html).not.toContain('name="addon" value="dediziert"');
      expect(html).toMatch(/<option value="priority"[^>]*disabled>/);
      expect(html).toContain("Alle Beträge netto zzgl. gesetzl. USt (Regelbesteuerung, derzeit 19 % im Inland).");
      expect(html).toContain("Alle Beträge netto zzgl. gesetzl. USt (19 %); Einrichtung einmalig");
      expect(html).toContain("Kostenpflichtige Online-Buchung ist deaktiviert");
      const { js } = rechnerAusSiteJs(w);
      expect(js).toContain("Jahresrabatt \"+JAHRES_RABATT+\" % (12 Mon.)");
      expect(js).not.toContain(" %/Mon.");
      expect(js).toContain("eur(r.rabattJahr)");
    } finally {
      rmSync(w, { recursive: true, force: true });
    }
  });

  bauprobe("Add-ons sind rabattfähig, Jahresrabatt rundet direkt jährlich (Parität zu preisRechnen & jahresVorauszahlungBerechnen)", { timeout: 20000 }, () => {
    const w = websiteBauen(pythonFinden());
    try {
      const { R } = rechnerAusSiteJs(w);
      const ent = R.passendeStufe(4, [200]);
      const addons = ["branding", "spezialberichte", "sso"];
      const web = R.preisFuer(
        ent, 4, [200],
        [{ id: "klinik", preis: 149 }, { id: "pflege", preis: 49 }, { id: "sicherheit", preis: 99 }],
        [], 3,
        { addonPreis: 49 + 49 + 99, intelPreis: 49, supportPreis: 149, einrichtungPreis: 499, zahlweise: "jahr" },
      );
      const srv = preisRechnen("2026-12-21", {
        tarif: "enterprise", planer: 4, betriebsleiter: 3, standortPersonen: [200],
        pakete: ["klinik", "pflege", "sicherheit"],
        addons, intelligence: "smart", support: "premium",
        einmalig: [{ art: "einrichtung", betrag: 499 }], zahlweise: "jahr",
      });
      const jv = jahresVorauszahlungBerechnen(srv.rabatt.basis, srv.rabatt.prozent);
      const einrCent = zuCent(499);
      const monatOhneEinrCent = zuCent(srv.zwischensumme) - einrCent;
      expect(web.addon).toBe(197);
      expect(web.support).toBe(149);
      expect(web.intel).toBe(49);
      expect(web.einrichtung).toBe(499);
      expect(web.rabatt).toBe(srv.rabatt.betrag);
      expect(web.rabattJahr).toBe(jv.rabattBetrag);
      expect(web.gesamt).toBe((monatOhneEinrCent - zuCent(srv.rabatt.betrag)) / 100);
      expect(web.jahresGesamt).toBe((monatOhneEinrCent * 12 - zuCent(jv.rabattBetrag)) / 100);

      /* Krummer Centbetrag: 89,05 € Basis -> 10 % monatlich 8,91 € (×12 wäre 106,92 €), direkt jährlich 106,86 €! */
      const basis = R.STUFEN.find((s) => s.id === "basis");
      const rundProbe = R.preisFuer(basis, 2, [20], [], [], 1, { addonPreis: 0.05, zahlweise: "jahr" });
      const rundJv = jahresVorauszahlungBerechnen(89.05, 10);
      expect(rundProbe.rabatt).toBe(8.91);
      expect(rundProbe.rabattJahr).toBe(rundJv.rabattBetrag);
      expect(rundProbe.rabattJahr).toBe(106.86);
      expect(rundProbe.jahresGesamt).toBe(rundJv.jahresNetto);
      expect(rundProbe.jahresGesamt).toBe(961.74);
    } finally {
      rmSync(w, { recursive: true, force: true });
    }
  });

  bauprobe("fail-closed: fehlender Add-on-Preis blendet nur dieses Add-on aus", { timeout: 20000 }, () => {
    const q = mkdtempSync(join(tmpdir(), "web-lp207-q-"));
    const o = mkdtempSync(join(tmpdir(), "web-lp207-o-"));
    try {
      cpSync(WEBSITE_QUELLE, q, { recursive: true, filter: (s) => !/[\\/]dist(?:[\\/]|$)/.test(s) });
      const pj = join(q, "preise.json");
      const d = JSON.parse(readFileSync(pj, "utf8"));
      d.addons.branding.preis = null;
      writeFileSync(pj, JSON.stringify(d));
      const res = spawnSync(pythonFinden(), ["-B", "-I", join(q, "build.py")], {
        env: { ...process.env, CENTRIC_OUT: o, PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(res.status, res.stderr).toBe(0);
      const html = readFileSync(join(o, "preise.html"), "utf8");
      expect(html).not.toContain('name="addon" value="branding"');
      expect(html).toContain('name="addon" value="spezialberichte"');
      expect(html).toContain('name="addon" value="sso"');
    } finally {
      rmSync(q, { recursive: true, force: true });
      rmSync(o, { recursive: true, force: true });
    }
  });

  bauprobe("Tarifstruktur-Vorschau formuliert „1. Betriebsleiter inklusive“ statt „1 zusätzlicher Betriebsleiter inklusive“", { timeout: 20000 }, () => {
    const out = mkdtempSync(join(tmpdir(), "web-lp207-tv-"));
    try {
      const r = spawnSync(pythonFinden(), ["-B", "-I", join(WEBSITE_QUELLE, "build.py")], {
        env: { ...process.env, CENTRIC_OUT: out, CENTRIC_TARIFVORSCHAU: "1", PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      });
      expect(r.status, r.stderr).toBe(0);
      const html = readFileSync(join(out, "preise.html"), "utf8");
      expect(html).toContain("1. Betriebsleiter inklusive");
      expect(html).not.toContain("zusätzlicher Betriebsleiter inklusive");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("L-P2-07 / L-P3-01 / L-P3-04: App-Mandantenrechner & geschlossene Gates", () => {
  it("rendert alle 2027-Steuerungen, sperrt Priority-Support, entfernt internen Dateipfad und hält Gates geschlossen", () => {
    const html = renderToStaticMarkup(h(Mandantenrechner));
    for (const id of ["mr-betriebsleiter", "mr-zahlweise", "mr-intel", "mr-support", "mr-einrichtung"]) {
      expect(html, id).toContain(`id="${id}"`);
    }
    for (const name of ["Sicherheitsdienst", "Pflege", "Klinik", "Industrie", "Individuelles Unternehmensbranding", "Zusätzliche Spezialberichte", "Single Sign-On (SSO)"]) {
      expect(html, name).toContain(name);
    }
    expect(html).toMatch(/<option[^>]*value="priority"[^>]*disabled=""/);
    expect(html).toContain(`Preisversion ${AKTUELLE_PREISVERSION}`);
    expect(html).toContain("Zentrale Preisquelle");
    expect(html).not.toContain("server/lib/preise.mjs");
    expect(html).toContain("Zuzüglich gesetzlicher Umsatzsteuer (19 %, Regelbesteuerung).");
    expect(html).not.toContain("Zuzüglich Umsatzsteuer.");
    expect(html).toContain("Kostenpflichtige Online-Buchung ist deaktiviert");
    expect(html).toContain('data-testid="tarifempfehlung-karte"');
    expect(html).toContain("Unverbindliche Empfehlung — keine automatische Buchung");
    expect(html).toContain("249,00");
    expect(html).toContain("599,00");
    expect(html).toContain("999,00");

    const quelle = readFileSync(join(WURZEL, "src/ansichten/mandantenrechner.jsx"), "utf8");
    expect(quelle).toContain("preisRechnen(AKTUELLE_PREISVERSION,");
    expect(quelle).not.toContain("Die Zahl der Beschäftigten bestimmt den Preis nicht");
    expect(quelle).not.toContain("server/lib/preise.mjs</code>");
    expect(quelle).toContain('useState("pro")');

    const preise = JSON.parse(readFileSync(join(WURZEL, "website/preise.json"), "utf8"));
    const vorschau = JSON.parse(readFileSync(join(WURZEL, "website/tarife-vorschau.json"), "utf8"));
    expect(preise.support.liste.find((x) => x.id === "priority").aktiv).toBe(false);
    expect(vorschau.buchungAktiv).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
  });

  it("formatiert Paketzeilen mit echtem Anzeigenamen und ohne doppelten Abzugstext (inklusive, angerechnet, berechnet, enthalten, nicht berechnet)", () => {
    const pv = preisversion(AKTUELLE_PREISVERSION);
    const liste = paketeAngebot().filter((x) => x.buchbar && typeof x.aufpreis === "number");
    const posten = paketPosten(pv, ["klinik", "pflege", "sicherheit", "industrie"], { inklusive: 2 });
    const texte = Object.fromEntries(posten.map((pk) => [pk.id, paketPostenText(pk, liste)]));
    expect(texte.klinik).toMatch(/^Klinik \(abz\. 99,00\s€\)$/);
    expect(texte.klinik).not.toContain("Branchenpaket");
    expect(texte.klinik).not.toContain("Inklusanrechnung");
    expect(texte.industrie).toBe("Industrie, Technik und Anlagen (inklusive)");
    expect(texte.sicherheit).toBe("Sicherheitsdienst (berechnet)");
    expect(texte.pflege).toBe("Pflege (in Klinik enthalten)");

    const nichtBerechnet = paketPosten(pv, ["pflege"], { inklusive: 0, berechenbar: () => false });
    expect(paketPostenText(nichtBerechnet[0], liste)).toBe("Pflege (nicht berechnet)");
  });

  it("blendet Jahresrabatt bei Individual/kontaktEmpfohlen aus und schützt priority & dediziert", () => {
    const html = renderToStaticMarkup(h(Mandantenrechner));
    expect(html).not.toContain("Dedizierte Serverumgebung");
    expect(html).not.toContain("Jahresrabatt");
    expect(html).not.toContain("Jahresbetrag");

    const quelle = readFileSync(join(WURZEL, "src/ansichten/mandantenrechner.jsx"), "utf8");
    expect(quelle).toContain("{a.rabattJahr > 0 && !a.kontaktEmpfohlen && (");
    expect(quelle).toContain('{zahlweise === "jahr" && !a.kontaktEmpfohlen && (');
    expect(quelle).toContain("addonOptionen.some((x) => x.abPreis && addons.includes(x.id))");
    expect(quelle).toContain("if (eintrag && eintrag.aktiv !== false) setSupport(id);");
    expect(quelle).toContain("disabled={s.aktiv === false}");
    expect(quelle).toContain("typeof a.preis === \"number\"");
    expect(quelle).toContain("paketPostenText(pk, buchbarePakete)");
    expect(quelle).not.toContain("pk.text");
  });

  bauprobe("Website-Rechner verbirgt Zeilen/Jahresrabatt im Individual-Fall (zahlweise=jahr)", { timeout: 20000 }, () => {
    const w = websiteBauen(pythonFinden());
    try {
      const { js, R } = rechnerAusSiteJs(w);
      const stufe = R.passendeStufe(2, [501]);
      const ind = R.preisFuer(stufe, 2, [501], [], [], 1, { zahlweise: "jahr" });
      expect(ind.kontakt).toBe(true);
      expect(js).toMatch(/if \(r\.kontakt\) \{\s*elZeilen\.innerHTML = "";\s*elZeilen\.hidden = true;/);
    } finally {
      rmSync(w, { recursive: true, force: true });
    }
  });
});
