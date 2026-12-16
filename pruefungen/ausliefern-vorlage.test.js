/* ==========================================================================
   AUSLIEFERUNGSVORLAGE (werkzeug/ausliefern/): Generator und Ablauf gegen Attrappen

   Läuft der Attrappentest werkzeug/ausliefern/ausliefern-test.sh: Generator (erzeugen.sh), Vorlage, ruecksprung.sh und abschalten.sh
   aus deploy/ laufen echt, docker, curl und die Sicherungsskripte sind Attrappen (docker prüft die Argumente). Kein Netz, kein
   Container, kein Server. Nach dem Start des neuen Abbilds gibt es nur R0 (Dienst aus), nie einen Start des bisherigen Abbilds.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync, execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERZ = path.join(WURZEL, "werkzeug", "ausliefern");
const MINDESTFAELLE = 72;

describe("Auslieferungsvorlage", () => {
  it("Vorlage, Generator und Attrappentest liegen vor", () => {
    for (const f of ["ausliefern.sh.vorlage", "erzeugen.sh", "ausliefern-test.sh"]) expect(existsSync(path.join(VERZ, f))).toBe(true);
  });

  it("Vorlage und Generator sind syntaktisch gültig, die Vorlage kennt keinen Abbild-Rückweg", () => {
    for (const f of ["ausliefern.sh.vorlage", "erzeugen.sh", "ausliefern-test.sh"]) {
      const r = spawnSync("bash", ["-n", path.join(VERZ, f)], { encoding: "utf8" });
      expect(r.status, f + ": " + r.stderr).toBe(0);
    }
    const v = readFileSync(path.join(VERZ, "ausliefern.sh.vorlage"), "utf8");
    expect(v).not.toMatch(/rueckweg_r1|REF_RUECK|D_RUECK/);
    expect(v).toMatch(/--pruefen=\$1/);
  });

  it("Attrappentest: alle Fälle bestanden", () => {
    const r = spawnSync("bash", [path.join(VERZ, "ausliefern-test.sh")], { encoding: "utf8", timeout: 600000, env: { ...process.env, LC_ALL: "C.UTF-8" }, maxBuffer: 1 << 26 });
    const ausgabe = (r.stdout || "") + (r.stderr || "");
    expect(ausgabe, ausgabe.split("\n").filter((z) => /FAIL|gescheitert/.test(z)).join("\n")).toMatch(/ALLE FAELLE BESTANDEN \(\d+\)/);
    const n = Number(/ALLE FAELLE BESTANDEN \((\d+)\)/.exec(ausgabe)?.[1] ?? 0);
    expect(n).toBeGreaterThanOrEqual(MINDESTFAELLE);
    expect(r.status).toBe(0);
  }, 600000);
});

/* ---------- BL-K1-15: Auswertung der Zugangssperre (Konstanten der Vorlage, hier gegen einen echten Loopback-Server und gegen server.mjs) ---------- */
const VORLAGE = () => readFileSync(path.join(VERZ, "ausliefern.sh.vorlage"), "utf8");
const konstante = (text, name) => {
  const m = new RegExp(`^readonly ${name}='(.*)'$`, "m").exec(text);
  if (!m) throw new Error(`Konstante ${name} fehlt in der Vorlage`);
  return m[1];
};
/** Führt SPERR_JS (wie im Container: node -e, PORT) gegen einen Loopback-Server aus, der `antwort` liefert. */
async function sperrAbfrage(js, antwort, { ohneServer = false } = {}) {
  const srv = createServer((req, res) => {
    if (!req.url.startsWith("/gesund?detail=1")) { res.statusCode = 404; res.end(); return; }
    res.setHeader("content-type", "application/json");
    res.end(typeof antwort === "string" ? antwort : JSON.stringify(antwort));
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const port = srv.address().port;
  if (ohneServer) await new Promise((ok) => srv.close(ok));
  try {
    return await new Promise((ok) => execFile(process.execPath, ["-e", js], { env: { ...process.env, PORT: String(port) }, timeout: 20000 },
      (_f, aus) => ok(String(aus).trim().split("\n").pop())));
  } finally { if (!ohneServer) await new Promise((ok) => srv.close(ok)); }
}
const lage = (widerrufbuch, kontowiderrufbuch) => ({ stufe: "warnung", pruefungen: { widerrufbuch: { stufe: "warnung", ...widerrufbuch }, kontowiderrufbuch: { stufe: "warnung", ...kontowiderrufbuch } } });
const OK = { stufe: "ok" };
/** Fälle: [Name, Antwort, erwartete Ausgabe] */
const SPERR_FAELLE = [
  ["Feld zugangssperre offen", { stufe: "ok", pruefungen: {}, zugangssperre: { geschlossen: false, arten: [], raeume: 0 } }, "ZUGANG OFFEN"],
  ["Feld zugangssperre geschlossen nennt die Arten", { stufe: "warnung", pruefungen: {}, zugangssperre: { geschlossen: true, arten: ["ruecksprung", "kontobuch"], raeume: 0 } }, "ZUGANG GESCHLOSSEN ruecksprung,kontobuch"],
  ["Feld hat Vorrang vor den Prüftexten", { ...lage({ text: "Rücksprung des Widerrufstands erkannt" }, OK), zugangssperre: { geschlossen: false, arten: [], raeume: 0 } }, "ZUGANG OFFEN"],
  ["älteres Abbild: Rücksprung im Prüftext", lage({ text: "Rücksprung des Widerrufstands erkannt oder nicht ausgeschlossen (Sperre bleibt auch über Neustarts): kein Zugangscode gilt" }, OK), "ZUGANG GESCHLOSSEN (Prüftext)"],
  ["älteres Abbild: Tor zu im Prüftext des Kontobuchs", lage(OK, { text: "Widerrufstand beim Start nicht angewandt: nur der Betreiberzugang gilt, beheben und neu starten" }), "ZUGANG GESCHLOSSEN (Prüftext)"],
  ["älteres Abbild: Räume gesperrt", lage(OK, { text: "Widerrufstand beim Start nicht angewandt: 2 Raum/Räume gesperrt, beheben und neu starten" }), "ZUGANG GESCHLOSSEN (Prüftext)"],
  ["älteres Abbild: Konto-Widerrufbuch nicht prüfbar", lage(OK, { text: "Konto-Widerrufbuch nicht prüfbar: kein Konto-Zugang gilt (BEREITSTELLUNG.md §5.4)" }), "ZUGANG GESCHLOSSEN (Prüftext)"],
  ["älteres Abbild: Zugangscode-Buch nicht prüfbar", lage({ text: "Widerrufbuch nicht prüfbar: kein Zugangscode gilt (BEREITSTELLUNG.md §5.4)" }, OK), "ZUGANG GESCHLOSSEN (Prüftext)"],
  ["älteres Abbild: nur der Hinweis ohne Sperre (Erstinbetriebnahme) ist offen", lage({ text: "Widerrufstand (Hinweis, nicht gesperrt): Höchststand fehlt in Ablage und Zustand" }, OK), "ZUGANG OFFEN"],
  ["älteres Abbild: Nachtrag offen ist keine Sperre", lage({ text: "Widerruf wirksam, Widerrufbuch nicht beschrieben (Nachtrag offen)" }, { text: "Widerruf wirksam, Konto-Widerrufbuch nicht beschrieben (Nachtrag offen)" }), "ZUGANG OFFEN"],
  ["älteres Abbild: alles ok", lage(OK, OK), "ZUGANG OFFEN"],
  ["weder Feld noch Prüfungen: unklar", { stufe: "ok" }, "ZUGANG UNKLAR"],
  ["Feld ohne boolesches geschlossen und ohne Prüfungen: unklar", { zugangssperre: { geschlossen: "nein" } }, "ZUGANG UNKLAR"],
  ["keine JSON-Antwort: unklar", "<html>kaputt", "ZUGANG UNKLAR"],
];

describe("Zugangssperre in der Erfolgskontrolle (BL-K1-15)", () => {
  it("die Auswertung im Container meldet jeden Zustand richtig (echter Loopback-Server, node -e wie im Container)", async () => {
    const js = konstante(VORLAGE(), "SPERR_JS");
    expect(js).not.toMatch(/@/); // der Generator ersetzt @…@ (erzeugen.sh): kein Platzhalterzeichen im Skript
    for (const [name, antwort, soll] of SPERR_FAELLE) expect(await sperrAbfrage(js, antwort), name).toBe(soll);
    expect(await sperrAbfrage(js, "", { ohneServer: true }), "Server nicht erreichbar").toBe("ZUGANG UNKLAR");
  }, 120000);

  it("die Logmuster erkennen jede geschlossene Sperre aus server.mjs und nicht den Erstinbetriebnahme-Hinweis", () => {
    const muster = new RegExp(konstante(VORLAGE(), "SPERRMUSTER"));
    const server = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    const zeilen = {
      geschlossen: ["ALARM Widerrufstand: Rücksprung erkannt oder nicht ausgeschlossen (Quelle x, 1 Einträge fehlen).", "ALARM Widerrufstand: Sperre nach Rücksprung besteht fort (festgehalten, nicht freigegeben).",
        "FEHLER Widerrufstand: Rücksprungprüfung beim Start gescheitert (x).", "FEHLER Widerrufstand: 2 Raum/Räume nicht abgeglichen (1 nicht lesbar) und gesperrt", "FEHLER Widerrufstand: x Ruhe und Austritte aus dem Buch sind nicht angewandt.",
        "WARNUNG Widerrufstand: x Einschränkungen der Ablage sind nicht ins Buch nachgetragen.", "FEHLER Rücksprung des Zustands: 3 Einträge der letzten Buchsicherung fehlen (codes).",
        "FEHLER Rücksprungprüfung des Zustands: x — Ablösebuch antwortet 503", "WARNUNG Rücksprungprüfung des Zustands: x", "WARNUNG Widerrufbuch: x Bis zur Klärung gilt kein Zugangscode",
        "WARNUNG Konto-Widerrufbuch: x Bis zur Klärung gilt kein Konto-Zugang", "FEHLER Löschbuch: 1 Raum/Räume nicht freigegeben (Buch nicht prüfbar)"],
      unbedenklich: ["ALARM Widerrufstand (Hinweis, keine Sperre): Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme)", "Widerrufstand: 3 Zugänge ruhend gesetzt, 1 Personen mit Austritt beendet",
        "Widerrufbuch: 12 Einträge, 0 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 0 Marken, 0 Regime-Marken angelegt", "Löschbuch: 3 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt", "Server lauscht auf Port 3000"],
    };
    for (const z of zeilen.geschlossen) expect(muster.test(z), z).toBe(true);
    for (const z of zeilen.unbedenklich) expect(muster.test(z), z).toBe(false);
    /* Abgleich mit server.mjs: jede Logzeile "ALARM Widerrufstand", die kein Hinweis ist, und jede FEHLER-/WARNUNG-Zeile der Bücher steht im Muster */
    for (const m of server.matchAll(/(?:ALARM|FEHLER|WARNUNG) (?:Widerrufstand|Widerrufbuch|Konto-Widerrufbuch|Rücksprung[a-zü]*(?: des Zustands)?|Löschbuch)[^`"]{0,40}/g)) {
      const text = m[0];
      if (/\(Hinweis, keine Sperre\)/.test(text)) { expect(muster.test(text), text).toBe(false); continue; }
      expect(muster.test(text), `server.mjs-Zeile nicht im Muster: ${text}`).toBe(true);
    }
  });

  it("Mutanten der Auswertung fallen auf (jede Änderung macht mindestens einen Fall rot)", async () => {
    const text = VORLAGE();
    const js = konstante(text, "SPERR_JS");
    const muster = konstante(text, "SPERRMUSTER");
    const jsMutanten = [
      ["geschlossen vertauscht", js.replace('z.geschlossen?"ZUGANG GESCHLOSSEN "', '!z.geschlossen?"ZUGANG GESCHLOSSEN "')],
      ["Prüftext-Erkennung ohne Rücksprung", js.replace("Rücksprung des Widerrufstands|", "")],
      ["Prüftext-Erkennung ohne nur der Betreiberzugang gilt", js.replace("nur der Betreiberzugang gilt|", "")],
      ["Prüftext-Erkennung ohne nicht prüfbar", js.replace("|nicht prüfbar: kein", "")],
      ["Prüftext-Erkennung ohne Räume", js.replace("Raum\\/Räume gesperrt|", "")],
      ["Fehler gilt als offen", js.replace('.catch(()=>console.log("ZUGANG UNKLAR"))', '.catch(()=>console.log("ZUGANG OFFEN"))')],
      /* "Wächter für fehlende Prüfungen entfernt" ist äquivalent (der catch fängt den TypeError ebenfalls als UNKLAR) und steht deshalb nicht in der Liste */
      ["Hinweis zählt als Sperre", js.replace("nicht prüfbar: kein", "nicht gesperrt")],
    ];
    for (const [name, mut] of jsMutanten) {
      expect(mut, `Mutant "${name}" hat nichts verändert`).not.toBe(js);
      let rot = false;
      for (const [, antwort, soll] of SPERR_FAELLE) if ((await sperrAbfrage(mut, antwort)) !== soll) { rot = true; break; }
      if (!rot && name === "Fehler gilt als offen") rot = (await sperrAbfrage(mut, "", { ohneServer: true })) !== "ZUGANG UNKLAR";
      expect(rot, `Mutant "${name}" überlebt`).toBe(true);
    }
    const hinweis = "ALARM Widerrufstand (Hinweis, keine Sperre): Höchststand fehlt";
    expect(new RegExp(muster.replace("ALARM Widerrufstand:", "ALARM Widerrufstand")).test(hinweis), "Mutant: Hinweis zählt als Sperre").toBe(true); // würde der Test oben melden
    expect(new RegExp(muster.replace("FEHLER Widerrufstand|", "")).test("FEHLER Widerrufstand: x"), "Mutant: FEHLER Widerrufstand fehlt").toBe(false);
  }, 180000);

  it("die Vorlage wertet beide Kontrollen aus und bricht bei jeder Abweichung ab (kein Erfolg bei geschlossener oder unklarer Sperre)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/n=\$\(logzaehlen "\$SPERRMUSTER" "\$1"\)/);
    expect(t).toMatch(/\[\[ "\$x" == "ZUGANG OFFEN" \]\] \|\| \{ ok=1;/);
    expect(t).toMatch(/\[\[ "\$n" == 0 \]\] \|\| \{ ok=1; SPERRBEFUND="Log"; \}/);
    expect(t).toMatch(/docker exec -i "\$DIENST" node -e "\$SPERR_JS"/);
    expect(t).toMatch(/sperrkontrolle "\$3" Kontrolle \|\| ok=1/);
  });

  it("docker logs liest stderr mit (der Server schreibt ALARM/FEHLER/WARNUNG mit console.error), scheitert fail-closed und wird begrenzt wiederholt (B4)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/docker logs --since "\$2" "\$DIENST" 2>&1\)/);
    expect(t).toMatch(/if \(\(rc != 0\)\); then echo 1; return 0; fi/); // nie 0 bei einem Fehler
    expect(t).toMatch(/for \(\(i = 0; i < 3; i\+\+\)\); do\n    if t=\$\(timeout 60 docker logs/);
    const server = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(server, "die Sperrzeilen gehen mit console.error auf stderr (deshalb 2>&1)").toMatch(/console\.error\(`ALARM Widerrufstand: Rücksprung/);
  });

  it("Endkontrolle vor ERFOLG mit Mindestabstand und R0 bei Treffer (B3), Zeitgrenze im Abruf (B6)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/SPERR_ABSTAND=15\b/);
    expect(t).toMatch(/sperr_endkontrolle \|\| \{ phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden/);
    expect(t.indexOf("sperr_endkontrolle ||")).toBeLessThan(t.indexOf('ERGEBNIS="ERFOLG"\n  GRUND="NEU $D_NEU läuft, Sicherung und Probe nachher ok'));
    expect(konstante(t, "SPERR_JS")).toMatch(/\{signal:AbortSignal\.timeout\(20000\)\}/);
  });
});
