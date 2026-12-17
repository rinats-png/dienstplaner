/* ==========================================================================
   AUSLIEFERUNGSVORLAGE (werkzeug/ausliefern/): Generator und Ablauf gegen Attrappen

   Läuft der Attrappentest werkzeug/ausliefern/ausliefern-test.sh: Generator (erzeugen.sh), Vorlage, ruecksprung.sh und abschalten.sh
   aus deploy/ laufen echt, docker, curl und die Sicherungsskripte sind Attrappen (docker prüft die Argumente). Kein Netz, kein
   Container, kein Server. Nach dem Start des neuen Abbilds gibt es nur R0 (Dienst aus), nie einen Start des bisherigen Abbilds.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync, execFile } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERZ = path.join(WURZEL, "werkzeug", "ausliefern");
const MINDESTFAELLE = 84;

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

/* ---------- Rückwegbedingung Plan-Nachtrag (17.12.): die Schalterliste hängt vom Rückwegabbild ab ---------- */
describe("Generator: Schalterliste der Rückwegbedingung", () => {
  const H = (c) => spawnSync("git", ["-C", WURZEL, "cat-file", "-e", `${c}^{commit}`]).status === 0;
  const ALT = "6926f5bce5a581e83b48405d4077abc82ce3535b";   // Stand vor der Einführung des Plan-Nachtrag-Schalters
  const NEU = "b0b833a07f1a0f9fbccb6bbeec43a5eea72f070f";   // kennt ihn
  const liste = (vor) => {
    const dir = mkdtempSync(path.join(tmpdir(), "erz-"));
    try {
      const r = spawnSync("bash", [path.join(VERZ, "erzeugen.sh"), "--neu-digest", `sha256:${"a".repeat(64)}`, "--neu-rev", "1".repeat(40), "--vor-digest", `sha256:${"b".repeat(64)}`, "--vor-rev", vor, "--ausgabe", dir], { encoding: "utf8" });
      if (r.status !== 0) return `FEHLER ${r.stdout}${r.stderr}`;
      return /readonly SCHALTER=\(([^)]*)\)/.exec(readFileSync(path.join(dir, `ausliefern-${"1".repeat(8)}.sh`), "utf8"))?.[1] ?? "KEINE";
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  it.skipIf(!H(ALT) || !H(NEU))("kennt das Rückwegabbild den Schalter, ist er keine Bedingung; sonst und bei unlesbarer Revision bleibt er Bedingung", () => {
    expect(liste(NEU)).toBe("CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_LOESCHBUCH");
    expect(liste(ALT)).toBe("CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_PLAN_NACHTRAG CENTRIC_LOESCHBUCH");
    expect(liste("2".repeat(40))).toBe("CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_PLAN_NACHTRAG CENTRIC_LOESCHBUCH");
  }, 60000);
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

  it("die Logmuster trennen geschlossene Sperren (R0) von Warnungen ohne Sperre (nur Vermerk) und erkennen nicht den Erstinbetriebnahme-Hinweis (BE-E9b, Entscheidung 10b)", () => {
    const muster = new RegExp(konstante(VORLAGE(), "SPERRMUSTER"));
    const warnmuster = new RegExp(konstante(VORLAGE(), "WARNMUSTER"));
    const server = ["server.mjs", "server/lib/widerrufstand.mjs"].map((f) => readFileSync(path.join(WURZEL, f), "utf8")).join("\n");
    const zeilen = {
      geschlossen: ["ALARM Widerrufstand: Rücksprung erkannt oder nicht ausgeschlossen (Quelle x, 1 Einträge fehlen).", "ALARM Widerrufstand: Sperre nach Rücksprung besteht fort (festgehalten, nicht freigegeben).",
        "FEHLER Widerrufstand: Rücksprungprüfung beim Start gescheitert (x).", "FEHLER Widerrufstand: 2 Raum/Räume nicht abgeglichen (1 nicht lesbar) und gesperrt", "FEHLER Widerrufstand: x Ruhe und Austritte aus dem Buch sind nicht angewandt.",
        "FEHLER Rücksprung des Zustands: 3 Einträge der letzten Buchsicherung fehlen (codes).",
        "FEHLER Rücksprungprüfung des Zustands: x — Ablösebuch antwortet 503", "WARNUNG Widerrufbuch: x Bis zur Klärung gilt kein Zugangscode",
        "WARNUNG Konto-Widerrufbuch: x Bis zur Klärung gilt kein Konto-Zugang", "FEHLER Löschbuch: 1 Raum/Räume nicht freigegeben (Buch nicht prüfbar)"],
      /* Warnungen ohne geschlossene Sperre: nur vermerken, den Dienst nicht anhalten */
      warnung: ["WARNUNG Widerrufstand: x Einschränkungen der Ablage sind nicht ins Buch nachgetragen.", "WARNUNG Widerrufstand: Hinweis nicht eingeordnet (x)",
        "WARNUNG Widerrufstand: Rücksprungprüfung gescheitert (x); 1 in Folge.", "ALARM Widerrufstand: laufende Rücksprungprüfung seit 3 Durchgängen nicht möglich (x). Höchststand und Buchlinie werden nicht verglichen; keine Sperre",
        "WARNUNG Rücksprungprüfung des Zustands: x", "WARNUNG Löschbuch: Stand-Marken nicht neu aufgebaut (x) — werkzeug/loeschbuch-marken.mjs --pruefen", "WARNUNG Widerrufbuch: x Das Buch ist prüfbar: Was darin steht, bleibt abgewiesen. Die Ablage ist aber NICHT nachgezogen",
        "WARNUNG Konto-Widerrufbuch: 2 Konto/Konten trugen ein abgelöstes Passwort (Rücksprung) — Passwort zurückgesetzt", "WARNUNG Konto-Widerrufbuch: 1 Konto/Konten mit Pflicht-Faktor ohne Faktor in der Ablage — Anmeldung gesperrt (403)",
        "WARNUNG Konto-Widerrufbuch: x Das Buch ist prüfbar: Was darin steht, bleibt abgewiesen. Die Ablage ist aber NICHT nachgezogen"],
      unbedenklich: ["ALARM Widerrufstand (Hinweis, keine Sperre): Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme)", "Widerrufstand: 3 Zugänge ruhend gesetzt, 1 Personen mit Austritt beendet",
        "Widerrufbuch: 12 Einträge, 0 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 0 Marken, 0 Regime-Marken angelegt", "Löschbuch: 3 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt", "Server lauscht auf Port 3000"],
    };
    for (const z of zeilen.geschlossen) expect(muster.test(z), z).toBe(true);
    for (const z of zeilen.warnung) { expect(muster.test(z), `Warnung ohne Sperre löst R0 aus: ${z}`).toBe(false); expect(warnmuster.test(z), `Warnung nicht erkannt: ${z}`).toBe(true); }
    for (const z of zeilen.unbedenklich) { expect(muster.test(z), z).toBe(false); expect(warnmuster.test(z), z).toBe(false); }
    /* Abgleich mit server.mjs: jede Logzeile "ALARM Widerrufstand", die kein Hinweis ist, und jede FEHLER-/WARNUNG-Zeile der Bücher steht in einem der beiden Muster */
    let gefunden = 0;
    for (const m of server.matchAll(/(?:ALARM|FEHLER|WARNUNG) (?:Widerrufstand|Widerrufbuch|Konto-Widerrufbuch|Rücksprung[a-zü]*(?: des Zustands)?|Löschbuch)[^`"]{0,40}/g)) {
      const text = m[0];
      if (/\(Hinweis, keine Sperre\)/.test(text)) { expect(muster.test(text) || warnmuster.test(text), text).toBe(false); continue; }
      expect(muster.test(text) || warnmuster.test(text), `server.mjs-Zeile in keinem Muster: ${text}`).toBe(true);
      gefunden++;
    }
    expect(gefunden, "Abgleich mit server.mjs und widerrufstand.mjs findet die Zeilen (nicht still leer)").toBeGreaterThanOrEqual(20);
    expect(server, "widerrufstand.mjs: die laufende Prüfung meldet mit ALARM/WARNUNG Widerrufstand").toMatch(/WARNUNG Widerrufstand: Rücksprungprüfung gescheitert/);
    /* Die Zeilen, die den Zugang schließen (Bis zur Klärung ...), stehen so im Server: Wird der Text geändert, würden sie unbemerkt zu Warnungen */
    expect(server).toMatch(/WARNUNG Widerrufbuch: \$\{grund\} Bis zur Klärung gilt kein Zugangscode/);
    expect(server).toMatch(/WARNUNG Konto-Widerrufbuch: \$\{grund\} Bis zur Klärung gilt kein Konto-Zugang/);
    expect(server).toMatch(/Das Buch ist prüfbar: Was darin steht, bleibt abgewiesen/);
    /* Mutation jeder Alternative des Musters: Fällt eine weg, muss mindestens eine Zeile der Liste „geschlossen“ unerkannt bleiben (Opus O17); ebenso für die Warnungen */
    for (const alt of konstante(VORLAGE(), "SPERRMUSTER").split("|")) {
      const ohne = new RegExp(konstante(VORLAGE(), "SPERRMUSTER").split("|").filter((x) => x !== alt).join("|"));
      expect(zeilen.geschlossen.some((z) => !ohne.test(z)), `Alternative „${alt}“ wird von keiner Zeile der Liste gebraucht`).toBe(true);
    }
    for (const alt of konstante(VORLAGE(), "WARNMUSTER").split("|")) {
      const ohne = new RegExp(konstante(VORLAGE(), "WARNMUSTER").split("|").filter((x) => x !== alt).join("|"));
      expect(zeilen.warnung.some((z) => !ohne.test(z)), `Warn-Alternative „${alt}“ wird von keiner Zeile der Liste gebraucht`).toBe(true);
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
    expect(new RegExp(muster.replace("ALARM Widerrufstand: Rücksprung erkannt|ALARM Widerrufstand: Sperre nach Rücksprung|", "ALARM Widerrufstand|")).test(hinweis), "Mutant: Hinweis zählt als Sperre").toBe(true); // würde der Test oben melden
    expect(new RegExp(muster + "|" + konstante(text, "WARNMUSTER")).test("WARNUNG Widerrufstand: Rücksprungprüfung gescheitert (x); 1 in Folge."), "Mutant: Warnung zählt als Sperre").toBe(true); // würde der Test oben melden
    expect(new RegExp(muster.replace("FEHLER Widerrufstand|", "")).test("FEHLER Widerrufstand: x"), "Mutant: FEHLER Widerrufstand fehlt").toBe(false);
  }, 180000);

  it("die Vorlage wertet beide Kontrollen aus und bricht bei jeder Abweichung ab (kein Erfolg bei geschlossener oder unklarer Sperre)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/mapfile -t zs < <\(logzaehlen "\$SPERRMUSTER" "\$1" "\$WARNMUSTER"\)\n  n="\$\{zs\[0\]:-1\}"; w="\$\{zs\[1\]:-0\}"/);
    expect(t, "Warnzeilen ohne Sperre werden nur vermerkt, sie setzen ok nicht").toMatch(/\[\[ "\$w" == 0 \]\] \|\| \{ meld "\$2 Warnzeilen im Log ohne geschlossene Sperre: \$w[^\n]*protokoll "WARNUNG: [^\n]*; \}/);
    expect(t.match(/Warnzeilen im Log[^\n]*/)[0]).not.toMatch(/ok=1/);
    expect(t).toMatch(/\[\[ "\$x" == "ZUGANG OFFEN" \]\] \|\| \{ ok=1;/);
    expect(t).toMatch(/\[\[ "\$n" == 0 \]\] \|\| \{ ok=1; SPERRBEFUND="Log"; \}/);
    expect(t).toMatch(/docker exec -i "\$DIENST" node -e "\$SPERR_JS"/);
    expect(t).toMatch(/sperrkontrolle "\$3" Kontrolle \|\| ok=1/);
    /* N1: alle drei Zählungen lesen ab dem Wechsel (Seit-Zeit), nie ab „jetzt“ (Opus O4) */
    expect(t).toMatch(/logzaehlen 'KRITISCH\|WARNUNG: Anfrage mit X-Forwarded-For' "\$3"/);
    expect(t).toMatch(/sperrkontrolle "\$T_WECHSEL" Endkontrolle/);
    expect(t.match(/sperrkontrolle "/g).length, "genau zwei Aufrufe von sperrkontrolle (Kontrolle, Endkontrolle)").toBe(2);
  });

  it("docker logs liest stderr mit (der Server schreibt ALARM/FEHLER/WARNUNG mit console.error), scheitert fail-closed und wird begrenzt wiederholt (B4)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/docker logs --since "\$2" "\$DIENST" 2>&1\)/);
    expect(t).toMatch(/if \(\(rc != 0\)\); then echo 1; return 0; fi/); // nie 0 bei einem Fehler
    expect(t).toMatch(/for \(\(i = 0; i < 3; i\+\+\)\); do\n    if t=\$\(timeout 60 docker logs/);
    const server = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(server, "die Sperrzeilen gehen mit console.error auf stderr (deshalb 2>&1)").toMatch(/console\.error\(`ALARM Widerrufstand: Rücksprung/);
  });

  it("ein hängender Server beendet die Abfrage nach der Zeitgrenze von 20 s mit ZUGANG UNKLAR (B6, Opus O16); ohne AbortSignal bliebe sie hängen", async () => {
    const js = konstante(VORLAGE(), "SPERR_JS");
    const haengend = async (code, grenzeMs) => {
      const sockets = new Set();
      const srv = createServer(() => { /* antwortet nie */ });
      srv.on("connection", (so) => { sockets.add(so); so.on("close", () => sockets.delete(so)); });
      await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
      const port = srv.address().port;
      // zeit-ok: misst die echte Wartezeit eines Kindprozesses gegen die Zeitgrenze AbortSignal.timeout(20000); eine feste Uhr würde die Messung verfälschen
      const t0 = Date.now();
      const aus = await new Promise((ok) => execFile(process.execPath, ["-e", code], { env: { ...process.env, PORT: String(port) }, timeout: grenzeMs, killSignal: "SIGKILL" },
        (_f, o) => ok(String(o).trim().split("\n").pop())));
      for (const so of sockets) so.destroy();
      await new Promise((ok) => srv.close(ok));
      return { aus, dauerMs: Date.now() - t0 };
    };
    /* Mutant ohne Zeitgrenze: hängt, bis der Prüfling ihn nach 4 s abbricht (leere Ausgabe, nicht UNKLAR) */
    const mutant = await haengend(js.replace(",{signal:AbortSignal.timeout(20000)}", ""), 4000);
    expect(mutant.aus, "Mutant ohne Zeitgrenze liefert kein ZUGANG UNKLAR").not.toBe("ZUGANG UNKLAR");
    const echt = await haengend(js, 40_000);
    expect(echt.aus).toBe("ZUGANG UNKLAR");
    expect(echt.dauerMs).toBeGreaterThanOrEqual(19_000);
    expect(echt.dauerMs).toBeLessThan(35_000);
  }, 90_000);

  it("Endkontrolle vor ERFOLG mit Mindestabstand und R0 bei Treffer (B3), Zeitgrenze im Abruf (B6)", () => {
    const t = VORLAGE();
    expect(t).toMatch(/SPERR_ABSTAND=15\b/);
    expect(t).toMatch(/sperr_endkontrolle \|\| \{ phase wechsel; stopp "Endkontrolle vor ERFOLG nicht bestanden/);
    const nachher = t.slice(t.indexOf("  phase nachher\n"));
    const iProbe = nachher.indexOf('probe_pruefen "$D_NEU" "$SNAP"');
    const iEnd = nachher.indexOf("  sperr_endkontrolle ||");
    const iErfolg = nachher.indexOf('  ERGEBNIS="ERFOLG"');
    expect(iProbe, "Probe nachher steht in der Phase nachher").toBeGreaterThan(0);
    expect(iEnd, "Endkontrolle steht nach Sicherung und Probe (N2, Opus O14)").toBeGreaterThan(iProbe);
    expect(nachher.indexOf('sicherung_pruefen "$D_NEU"')).toBeLessThan(iProbe);
    expect(iErfolg, "unmittelbar vor ERFOLG").toBeGreaterThan(iEnd);
    expect(nachher.slice(iEnd, iErfolg), "zwischen Endkontrolle und ERFOLG keine weitere Prüfung").not.toMatch(/_pruefen |sicherung|probe|kontrollen /);
    expect(t.match(/sperr_endkontrolle \|\|/g).length, "genau eine Endkontrolle").toBe(1);
    expect(konstante(t, "SPERR_JS")).toMatch(/\{signal:AbortSignal\.timeout\(20000\)\}/);
  });
});
