/* ==========================================================================
   W68 — DATENVERTRÄGLICHKEIT ZWISCHEN DEM LIVE-STAND UND DEM AUSLIEFERUNGSSTAND (Hin- und Rückweg)

   Prüft lokal und nur mit synthetischen Daten, ob der neue Stand eine vom alten Stand geschriebene Ablage liest und
   beschreibt, ob der alte Stand (Rollback) die danach vom neuen Stand beschriebene Ablage samt `zustand/` verträgt und
   ob eine Sicherung des alten Stands unter dem neuen Stand zurückgespielt werden kann.

   Eine Wegwerfablage CENTRIC_DATEN und ein Wegwerfzustand CENTRIC_ZUSTAND (Temp-Verzeichnis). Pfeffer,
   Verwalterschlüssel und alle TOTP-Geheimnisse entstehen zufällig in diesem Prozess und werden nie ausgegeben.
   Der Zustand wird beim Versionswechsel NIE zurückgesetzt (wie beim Rollback auf dem VPS).

   Profile (--profil, Vorgabe live):
     aus        alle Schalter aus
     live       der Schalterstand der Produktion laut docs/CENTRIC-STAND.md (DEMO, SELBSTSTART, TEILSPEICHERUNG,
                ABSCHLUSS_SEGMENTWEISE, ABSCHLUSS_OHNE_SPERRE, IMPORT_AKTIV, SCHICHTMODELL_PFLEGE, HILFE_ASSISTENT=suche
                und die am 17.12.2026 freigegebenen Produktschalter)
     vierAugen  live + CENTRIC_LOHN_ZWEITE_FREIGABE=true (Lohnexport: Freigabe und Bestätigung durch zwei Leitungen)
     vollNeu    vierAugen + CENTRIC_LOHN_FREIGABE_PERSON=true (neue Felder wer.zugang, neues zustand/-Buch)
   --modus production (Vorgabe) | development. In production: Verwalter- und Betreiberfaktor (TOTP) über die API.

   Phasen:
     1 ALT  Verwalterfaktor, Betreiber mit Faktor, zwei Muster-Betriebe (/api/bestand-anlegen), Zugänge über
            /api/zugaenge (frischer Code), persönlicher Code über /api/einladung + annehmen, ein Selbststart-Betrieb
            (nur mit CENTRIC_SELBSTSTART), Plan (PUT, mit Teilspeicherung auch /api/bestand/teile), Korrekturen, Antrag,
            Abschluss 2026-10, Lohnexport 2026-10 (vierAugen: nur die Freigabe der ersten Leitung). → Sicherung (Kopie)
     2 NEU  Lesen ohne Verlust; Lohnexport 2026-10 bestätigen (vierAugen: zweite Leitung bestätigt die ALT-Freigabe);
            neue Person, Selbstkorrektur, Abschluss 2026-11, Abschluss 2026-09 und dessen Freigabe/Export;
            W83 P6 (4): ein Schichtmodell mit künftiger Fassung (m.schichtmodellFassungen, Betriebsebene)
     3 ALT  Rückweg: Lesen (ALT liefert das unbekannte Betriebsfeld schichtmodellFassungen nicht aus — geprüft wird es in der
            Ablage), Rundweg-PUT, Modelländerung (Tage), Fassungen danach unverändert gespeichert, Sperre des exportierten Monats, Lohnexport 2026-09 bestätigen (vierAugen:
            Freigabe aus NEU), Wiederöffnen/Abschluss 2026-11
     4 NEU  wieder vorwärts: Lesen, Schreiben, Wiederöffnen/Abschluss 2026-11; Fassung wie in Phase 2, Grundfassung = ALT-Stand
     5 NEU  Sicherung aus Phase 1 (von ALT geschrieben) als Dateikopie zurückgespielt, `zustand/` von NEU bleibt:
            Lesen = Stand der Sicherung, Anmeldung, Schreiben, Abschluss, Lohnexport
   W83 (F4, Selbstkorrektur gesperrt): Die eigene Zeit der Leitung korrigiert in ALT die Leitung selbst (Phase 1 und 3, alte
   Regel, Kennzeichen selbstfreigabe), in NEU nicht (403 SELBSTKORREKTUR, Phase 2 und 4 — erwartete, dokumentierte
   Verhaltensänderung). In NEU korrigiert sie die zweite Leitung l2, als „alte entscheidende Person“ eingerichtet (Person und
   persönlicher Zugang mit zweitem Faktor ≥ 30 Tage; nach Phase 1 in der Wegwerfablage vordatiert, wie
   pruefungen/entscheidende-alt.mjs). Geprüft wird weiter: die Kennzeichen überstehen ALT→NEU→ALT→NEU, NEU zählt sie im Abschluss.

   W114 (Rückweglücken): ALT 5a1dca7b auf Daten des neuen Stands, je Regel ohne Schalter:
     F1      NEU weist den Abschluss über den Platzhaltercode der Planung (Selbststart aus ALT) ab (Phase 2 und 4); ALT
             nimmt ihn an → Rückweg-Risiko (Phase 3). Ohne CENTRIC_SELBSTSTART (Profil aus): übersprungen.
             W117: ebenso für einen Leitungszugang ohne Person (BE über /api/zugaenge, Betrieb basis, Monat 2026-08) —
             in allen Profilen. Gemessen: ALT und NEU öffnen dafür schon keine Sitzung (E-D1, 403 bei der Anmeldung).
     F13/F15 NEU legt über das Produkt eine Sicherung an, ändert danach Ist-Zeit und Anker der Betriebsfolge; ALT spielt
             sie zurück (Phase 3): kein Absturz, Stempel, Abschlüsse und neue Felder bleiben; Ist-Zeit und Anker werden
             gemessen (Rückweg-Risiko, wenn zurückgedreht). Phase 4: NEU auf den ALT-Daten — Ist-Zeit bleibt, andere
             Betriebsfolge 409 WIEDERHERSTELLEN_BETRIEBSFOLGE.
     F16     Feed der Beschäftigten aus ALT als Altfeed (ohne Herkunft); nach Phase 2 bereinigt ihn der Datenschutzlauf
             des neuen Stands (altlinksBereinigen, Sperrnachweis in zustand/zugang-widerrufe.json), eine Host-Rücksicherung
             bringt den Eintrag zurück. Phase 3: ALT liefert ihn aus? (Rückweg-Risiko); ALT lässt das Sperrbuch unverändert.
             Phase 4 und 5: NEU sperrt (404) und entfernt den Eintrag, auch nach dem Zurückspielen der Sicherung.
     A-6     NEU: Mindestgruppe 4 → 422 KLEINGRUPPE_UNGUELTIG, 7 gespeichert; ALT behält 7 und nimmt 3 an (Rückweg-Risiko);
             NEU liest 3 fail-closed (≥ 5) und weist neue ungültige Werte wieder ab.
   Ergebnis: bestanden · fehlgeschlagen · übersprungen · Rückweg-Risiken (zusammenfassung). Risiken sind kein Fehlschlag,
   werden aber immer mit Namen ausgegeben.

   Je Phasenwechsel: keine Datei verschwindet (Ablage und Zustand), Start ändert keine Raum-/Kontodatei, Lesen ohne
   Verlust, keine Antwort 5xx.

   W249 (ALT-Stände, --alt-stand, Vorgabe = Produktionsstand 5b70b60a): Die Beschreibung oben gilt für `5a1dca7b` und bleibt
   unter `--alt-stand 5a1dca7b` unverändert. Der Produktionsstand 5b70b60a kennt F1, F4, F15, F16 und A-6 selbst; dort gilt:
     F4      ALT weist die Selbstkorrektur ab (403, nichts geändert; Phase 1 und 3). Der Altbestand mit Kennzeichen
             selbstfreigabe (aus der Zeit vor F4) wird nach Phase 1 als zwei Ereignisse in der Form von ALT in die Wegwerfablage
             gelegt; beide müssen ALT→NEU→ALT→NEU überstehen und gezählt werden.
     F13/F15 ALT verweigert die Rücksicherung bei anderer Betriebsfolge (409, nichts geändert); nach Rückstellen des Ankers
             spielt ALT zurück (Merker: eine Planzelle von nach der Sicherung ist weg), Ist-Zeiten bleiben.
     F1, F16, A-6  in ALT keine Rückweg-Risiken, sondern Prüfungen. A-6: für das fail-closed-Lesen wird ein Altwert 3 gelegt.
     W248    NEU führt frühere Personalnummern, der Löschlauf entfernt sie; Rückweg: ALT liefert sie weder Planung noch
             Beschäftigten aus und behält sie. Was ALT nicht kann (nachführen, beim Löschlauf entfernen), ist Rückweg-Risiko.
             W248b: Eine zweite Restperson (Betrieb basis, in ALT per Speichern anonymisiert) verliert die Reste in NEU allein
             durch das Speichern der Leitung (Prüfung).
             W248c: Die Rücksicherung in NEU muss die nach der Sicherung benutzten Nummern in der Liste behalten (Prüfung).
     Phase 4b ALT spielt seine eigene Produktsicherung aus Phase 1 auf den von NEU beschriebenen Daten zurück und arbeitet weiter.
     Phase 6  Dateikopie aus Phase 1 zurückgespielt und wieder ALT gestartet (`zustand/` von NEU): lesen und weiterarbeiten.

   Aufruf:
     node werkzeug/datenvertraeglichkeit.mjs --alt <Quellbaum des ALT-Stands> --neu <Quellbaum> [--profil live|aus|vierAugen|vollNeu]
          [--alt-stand 5b70b60a|5a1dca7b] [--modus production|development] [--bericht datei.json] [--port 8931] [--behalten]
   Den Quellbaum des Live-Stands: `git worktree add --detach <ordner> 5b70b60a` (node_modules verlinken).
   Ist --alt ein git-Baum, muss sein HEAD zu --alt-stand passen (sonst Exit 2).
   Exitcode 0 nur ohne „fehlgeschlagen“. Keine Codes, Token, Schlüssel oder Geheimnisse in Ausgabe oder Bericht.
   ========================================================================== */
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, mkdir, stat, cp } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
/* W247: Ältere Stände kennen CENTRIC_LAUSCHADRESSE nicht; der Vorlauf hält auch sie auf loopback. */
const NUR_LOKAL = new URL("./nur-lokal.mjs", import.meta.url).href;

/* ------------------------------ Vergleich -------------------------------- */

/** Unterschiede zwischen `a` (vorher) und `b` (nachher): fehlt (in b nicht mehr da), geändert (Wert anders),
    neu (nur in b). Arrays je Stelle; ein längeres Array in b ergibt „neu“ für die zusätzlichen Stellen.
    @returns {{ art: "fehlt"|"geaendert"|"neu", pfad: string }[]} */
export function unterschiede(a, b, pfad = "") {
  /** @type {{ art: "fehlt"|"geaendert"|"neu", pfad: string }[]} */
  const aus = [];
  const objekt = (x) => x !== null && typeof x === "object";
  if (!objekt(a) || !objekt(b) || Array.isArray(a) !== Array.isArray(b)) {
    if (!Object.is(a, b) && JSON.stringify(a) !== JSON.stringify(b)) aus.push({ art: "geaendert", pfad: pfad || "/" });
    return aus;
  }
  const schluessel = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of schluessel) {
    const p = `${pfad}/${k}`;
    const inA = Object.prototype.hasOwnProperty.call(a, k) && a[k] !== undefined;
    const inB = Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
    if (inA && !inB) aus.push({ art: "fehlt", pfad: p });
    else if (!inA && inB) aus.push({ art: "neu", pfad: p });
    else if (inA && inB) aus.push(...unterschiede(a[k], b[k], p));
  }
  return aus;
}

/** Nur die Verluste: Pfade, die vorher da waren und fehlen oder sich geändert haben — außer erlaubten Präfixen. */
export function verluste(a, b, erlaubt = []) {
  return unterschiede(a, b).filter((u) => u.art !== "neu" && !erlaubt.some((e) => (typeof e === "string" ? u.pfad === e || u.pfad.startsWith(e + "/") : e.test(u.pfad))));
}

/** Schalterstand der Produktion laut docs/CENTRIC-STAND.md („Schalter live“, Stand 17.12.2026). */
export const LIVE_SCHALTER = Object.freeze({ CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true", CENTRIC_TEILSPEICHERUNG: "true",
  CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true", CENTRIC_IMPORT_AKTIV: "true",
  CENTRIC_SCHICHTMODELL_PFLEGE: "true", CENTRIC_HILFE_ASSISTENT: "suche",
  /* seit 17.12.2026 zusätzlich (docs/acc45/PRODUKTIV-SCHALTER-1217.md, PRODUKTIV-SCHALTER-LOHN-1217.md) */
  CENTRIC_LOHNARTEN_EDITOR: "true",
  CENTRIC_LOHN_MEHRARBEIT_WAHL: "true",
  CENTRIC_LOHN_ZUSCHLAGSBASIS: "true",
  CENTRIC_LOHN_KLAERUNG: "true",
  CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
  CENTRIC_SELBSTSTART_PERSONENGEBUNDEN: "true",
  CENTRIC_IMPORT_PLANMUSTER: "true",
  CENTRIC_ALTPLAN_VORSCHAU: "true",
  CENTRIC_VORGABEN_PROBELAUF: "true",
  CENTRIC_BERICHT_WUNSCH: "true",
  CENTRIC_LEITSTAND_HINWEISE: "true",
  CENTRIC_REGELREGISTER_SCHREIBEN: "true",
  CENTRIC_VERTRAGSDATEN: "true",
  CENTRIC_JARBSCHG13_HINWEIS: "true",
  CENTRIC_VERTRETUNG_AGGREGIERT: "true",
  CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG: "true",
  CENTRIC_VERTRETUNG_ART: "true",
  CENTRIC_PLAN_NACHTRAG: "true" });
export const PROFILE = Object.freeze({ aus: {}, live: LIVE_SCHALTER, vierAugen: { ...LIVE_SCHALTER, CENTRIC_LOHN_ZWEITE_FREIGABE: "true" },
  /* vierAugen + Einzelrecht-Schalter: NEU hält den Zugang an jeder Abschlussaktion fest (wer.zugang) und legt das
     Widerrufbuch lohnfreigabe-widerruf.json in zustand/ an — ALT findet es beim Rückweg vor (ALT kennt den Namen nicht). */
  vollNeu: { ...LIVE_SCHALTER, CENTRIC_LOHN_ZWEITE_FREIGABE: "true", CENTRIC_LOHN_FREIGABE_PERSON: "true" } });

/** W249: Bekannte ALT-Stände. `regelnInAlt`: ALT kennt F1, F4, F15, F16 und A-6 selbst. Ein neuer Produktionsstand wird hier
    eingetragen; die Wahl ist ausdrücklich (nie aus dem Verhalten von ALT abgeleitet — sonst wählte ein kaputtes ALT sich
    selbst die schwächere Prüfung). */
export const ALT_STAENDE = Object.freeze({ "5b70b60a": Object.freeze({ regelnInAlt: true }), "5a1dca7b": Object.freeze({ regelnInAlt: false }),
  /* 09.12.: 99163582, b698166b (Produktion seit 09.12. 06:25) und f0d1e9c5 (Rückweg-Stand) sind Nachfahren von 5b70b60a, kennen also F1, F4, F15, F16 und
     A-6 (regelnInAlt), und enthalten W248 selbst (`w248InAlt`): ALT kennt das Feld frueherePersonalnummern, führt die Liste bei einer Nummernänderung
     selbst nach und entfernt sie bei der Anonymisierung. Die fünf W248-Prüfungen, die ein unbekanntes Feld voraussetzen, erwarten dann dieses Verhalten. */
  "99163582": Object.freeze({ regelnInAlt: true, w248InAlt: true }), "b698166b": Object.freeze({ regelnInAlt: true, w248InAlt: true }),
  "f0d1e9c5": Object.freeze({ regelnInAlt: true, w248InAlt: true }) });
export const PRODUKTIONSSTAND = "b698166b";

/** W114: Ergebniszeile. Ein Rückweg-Risiko (ALT kann eine Regel des neuen Stands nicht halten) zählt weder als bestanden
    noch als fehlgeschlagen, steht aber immer mit Namen in der Zeile; übersprungene Prüfungen stehen mit Grund in der Zahl.
    @param {{ profil: string, modus: string, ergebnisse: { phase: string, name: string, ok: boolean }[],
      risiken: { phase: string, name: string }[], uebersprungen: { phase: string, name: string, grund: string }[] }} o */
export function zusammenfassung({ profil, modus, ergebnisse, risiken, uebersprungen }) {
  const bestanden = ergebnisse.filter((x) => x.ok).length, fehl = ergebnisse.filter((x) => !x.ok);
  const liste = (l, f) => (l.length ? ` (${l.map(f).join("; ")})` : "");
  const text = `Ergebnis (Profil ${profil}, ${modus}): bestanden ${bestanden} · fehlgeschlagen ${fehl.length}${liste(fehl, (x) => `${x.phase}: ${x.name}`)}`
    + ` · übersprungen ${uebersprungen.length}${liste(uebersprungen, (x) => `${x.phase}: ${x.name} — ${x.grund}`)}`
    + ` · Rückweg-Risiken ${risiken.length}${liste(risiken, (x) => `${x.phase}: ${x.name}`)}`;
  return { text, exit: fehl.length ? 1 : 0 };
}

/* ------------------------------- Aufruf ---------------------------------- */

const istHaupt = import.meta.url === pathToFileURL(path.resolve(process.argv[1] || "")).href;
if (istHaupt) await hauptlauf();

async function hauptlauf() {
  const argv = process.argv.slice(2);
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const ALT = arg("--alt") && path.resolve(arg("--alt")), NEU = arg("--neu") && path.resolve(arg("--neu"));
  if (!ALT || !NEU) { console.error("Aufruf: --alt <Quellbaum> --neu <Quellbaum> [--profil live|aus|vierAugen] [--modus production|development]"); process.exit(2); }
  for (const d of [ALT, NEU]) if (!(await stat(path.join(d, "server.mjs")).catch(() => null))) { console.error(`server.mjs fehlt in ${d}`); process.exit(2); }
  const PROFIL = arg("--profil") || "live";
  if (!Object.prototype.hasOwnProperty.call(PROFILE, PROFIL)) { console.error(`Unbekanntes Profil ${PROFIL}`); process.exit(2); }
  const MODUS = arg("--modus") || "production";
  if (!["production", "development"].includes(MODUS)) { console.error(`Unbekannter Modus ${MODUS}`); process.exit(2); }
  const SCHALTER = PROFILE[PROFIL];
  const ALT_STAND = arg("--alt-stand") || PRODUKTIONSSTAND;
  if (!Object.prototype.hasOwnProperty.call(ALT_STAENDE, ALT_STAND)) { console.error(`Unbekannter ALT-Stand ${ALT_STAND}`); process.exit(2); }
  const REGELN_IN_ALT = ALT_STAENDE[ALT_STAND].regelnInAlt;
  const W248_IN_ALT = ALT_STAENDE[ALT_STAND].w248InAlt === true;
  if (await stat(path.join(ALT, ".git")).catch(() => null)) {
    const kopf = spawnSync("git", ["-C", ALT, "rev-parse", "HEAD"], { encoding: "utf8" });
    if (kopf.status !== 0 || !kopf.stdout.startsWith(ALT_STAND)) { console.error(`--alt ist nicht der Stand ${ALT_STAND}`); process.exit(2); }
  }
  const VIER_AUGEN = SCHALTER.CENTRIC_LOHN_ZWEITE_FREIGABE === "true";
  const SELBSTSTART = SCHALTER.CENTRIC_SELBSTSTART === "true";
  const TEILWEG = SCHALTER.CENTRIC_TEILSPEICHERUNG === "true";
  const PORT = Number(arg("--port") || 8931);
  const BASIS = `http://127.0.0.1:${PORT}`;
  const BERICHT = arg("--bericht");
  const BEHALTEN = argv.includes("--behalten");

  /* TOTP und Lohnausgabe mit den Bibliotheken des neuen Stands (dieselben Verfahren in beiden Ständen). */
  const Z = await import(pathToFileURL(path.join(NEU, "server/lib/zweifaktor.mjs")).href);
  const MA = await import(pathToFileURL(path.join(NEU, "server/lib/monatsabschluss.mjs")).href);

  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w68-dv-"));
  const DATEN = path.join(wurzel, "daten"), ZUSTAND = path.join(wurzel, "zustand"), STATIK = path.join(wurzel, "statik");
  const SICHERUNG = path.join(wurzel, "sicherung-phase1");
  for (const d of [DATEN, ZUSTAND, STATIK]) await mkdir(d, { recursive: true });
  await writeFile(path.join(STATIK, "index.html"), "<!doctype html><title>W68</title>");
  const ADMIN = "w68-verwaltung-" + randomBytes(12).toString("hex");
  const PFEFFER = "w68-pfeffer-" + randomBytes(12).toString("hex");
  const geheim = new Set([ADMIN, PFEFFER]);
  const merken = (x) => { if (typeof x === "string" && x.length >= 6) geheim.add(x); return x; };
  const sauber = (s) => { let t = String(s); for (const g of geheim) t = t.split(g).join("[geschwärzt]"); return t.replace(/[A-Za-z0-9_-]{40,}/g, "[merkmal]").slice(0, 400); };

  /* --------------------------- Server ---------------------------------- */
  let srv = null; let fehlerZeilen = []; let stand = "";
  function umgebung() {
    const env = {};
    for (const k of ["PATH", "HOME", "LANG", "TZ", "TMPDIR"]) if (process.env[k] !== undefined) env[k] = process.env[k];
    /* Nur diese Werte: kein Schalter aus dem Aufrufer, nur die des Profils. */
    return { ...env, ...SCHALTER, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_STATIK: STATIK, CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: PFEFFER, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      NODE_ENV: MODUS, CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
      CENTRIC_BASIS: BASIS };
  }
  async function starten(baum, name) {
    stand = name; fehlerZeilen = [];
    srv = spawn(process.execPath, ["--import", NUR_LOKAL, "server.mjs"], { cwd: baum, env: umgebung(), stdio: ["ignore", "ignore", "pipe"] });
    srv.stderr.on("data", (c) => { for (const z of String(c).split("\n")) if (z.trim()) fehlerZeilen.push(sauber(z)); });
    for (let i = 0; i < 150; i++) {
      try { if ((await fetch(BASIS + "/gesund")).ok) return; } catch { /* startet noch */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`${name}: Server antwortet nicht. ${fehlerZeilen.join(" | ")}`);
  }
  async function stoppen() {
    if (!srv) return;
    const s = srv; srv = null;
    await new Promise((r) => { s.once("exit", r); s.kill("SIGTERM"); setTimeout(() => { s.kill("SIGKILL"); }, 5000); });
  }

  /* ---------------------------- HTTP ----------------------------------- */
  const status5xx = [];
  let xff = 0;
  async function http(pfad, { methode = "GET", token = null, rumpf, kopf = {} } = {}) {
    for (let versuch = 0; ; versuch++) {
      xff++;
      const a = await fetch(BASIS + pfad, { method: methode,
        headers: { origin: BASIS, "x-forwarded-for": `10.68.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`,
          ...(token ? { authorization: `Bearer ${token}` } : {}), ...(rumpf !== undefined ? { "content-type": "application/json" } : {}), ...kopf },
        body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
      const text = await a.text();
      if (a.status === 429 && versuch < 4) {
        const s = Math.min(120, Math.max(1, Number(a.headers.get("retry-after")) || 30));
        console.log(`  (Bremse auf ${sauber(pfad)}: ${s} s warten)`);
        await new Promise((r) => setTimeout(r, s * 1000));
        continue;
      }
      if (a.status >= 500) status5xx.push(`${stand} ${methode} ${pfad} ${a.status} ${sauber(text)}`);
      let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
      if (d && typeof d === "object") { merken(d.token); merken(d.zugangscode); merken(d.geheimnis); merken(d.nachweis); merken(d.einladung); merken(d.geheim); }
      return { status: a.status, text: sauber(text), d: d && typeof d === "object" ? d : {} };
    }
  }

  /* ----------------------------- TOTP ---------------------------------- */
  /** Faktor: { geheimnis, letzter } — jeder Schritt nur einmal (der Server nimmt einen Code nur einmal an). */
  async function naechsterCode(f) {
    let schritt = Math.max((f.letzter ?? -1) + 1, Z.schrittZu(Date.now()) - 1);
    while (schritt > Z.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
    f.letzter = schritt;
    return Z.hotp(Z.base32Dekodieren(f.geheimnis), schritt);
  }
  const faktoren = new Map();   // Zugangscode → Faktor
  /** Anmeldung mit Zugangscode; richtet den zweiten Faktor ein, wenn der Server es verlangt (wie ein Betreiber). */
  async function anmelden(code) {
    let a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    if (a.status === 403 && a.d.zweifaktor === "einrichten") {
      const b = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktorAktion: "beginnen" } });
      if (!b.d.geheimnis) return a;
      const f = { geheimnis: b.d.geheimnis, letzter: null };
      faktoren.set(code, f);
      const c = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: await naechsterCode(f) } });
      if (c.status !== 200) return c;
      a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktor: await naechsterCode(f) } });
    } else if ((a.status === 401 || a.status === 403) && a.d.zweifaktor === "erforderlich" && faktoren.has(code)) {
      a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktor: await naechsterCode(faktoren.get(code)) } });
    }
    return a;
  }
  /** Freiwilliger zweiter Faktor für einen Code (beginnen, bestätigen, neu anmelden); das Geheimnis bleibt im Prozess. */
  async function faktorEinrichten(art, wer) {
    const code = R[art].codes[wer];
    const b = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktorAktion: "beginnen" } });
    if (!b.d || !b.d.geheimnis) return false;
    const f = { geheimnis: merken(b.d.geheimnis), letzter: null };
    faktoren.set(code, f);
    const c = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: await naechsterCode(f) } });
    if (c.status !== 200) return false;
    const a = await anmelden(code);
    if (a.status !== 200 || !a.d.token) return false;
    R[art].T[wer] = a.d.token;
    return true;
  }
  const verwalter = { geheimnis: null, letzter: null, nachweis: null };
  async function verwalterFaktor() {
    const z = (rumpf) => http("/einrichten/zweifaktor", { methode: "POST", rumpf: { verwaltung: ADMIN, ...rumpf } });
    const b = await z({ aktion: "beginnen" });
    if (!b.d.geheimnis) return b;
    verwalter.geheimnis = b.d.geheimnis;
    const f = await z({ aktion: "bestaetigen", zweifaktor: await naechsterCode(verwalter) });
    if (f.status !== 200) return f;
    const n = await z({ aktion: "nachweis", zweifaktor: await naechsterCode(verwalter) });
    verwalter.nachweis = n.d.nachweis || null;
    return n;
  }
  const verwalterKopf = () => (verwalter.nachweis ? { "x-centric-zweifaktor-nachweis": verwalter.nachweis } : {});

  /* ---------------------------- Ergebnis ------------------------------- */
  /** @type {{ phase: string, name: string, ok: boolean, detail: string }[]} */
  const ergebnisse = [];
  function pruefe(name, ok, detail = "") {
    ergebnisse.push({ phase: stand, name, ok: !!ok, detail: ok ? "" : sauber(detail) });
    console.log(`  ${ok ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${ok || !detail ? "" : ` — ${sauber(detail)}`}`);
    return !!ok;
  }
  /** W114: Rückweg-Risiko — `ok` heißt, ALT hält die Regel doch; sonst wird es als Risiko geführt (nicht verschwiegen). */
  const risiken = [];
  function risiko(name, ok, detail = "") {
    if (ok) return pruefe(`${name} (hält auch in ALT)`, true);
    risiken.push({ phase: stand, name, detail: sauber(detail) });
    console.log(`  RÜCKWEG-RISIKO  ${name}${detail ? ` — ${sauber(detail)}` : ""}`);
    return false;
  }
  const uebersprungen = [];
  function ueberspringe(name, grund) { uebersprungen.push({ phase: stand, name, grund }); console.log(`  ÜBERSPRUNGEN    ${name} — ${grund}`); }
  const befunde = [];
  function befund(name, wert) { befunde.push({ phase: stand, name, wert }); console.log(`  BEFUND          ${name}: ${typeof wert === "string" ? wert : JSON.stringify(wert)}`); }

  /* ----------------------------- Ablage -------------------------------- */
  async function dateiStand(ordner) {
    /** @type {Record<string,string>} */
    const aus = {};
    async function lauf(d) {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await lauf(p);
        else aus[path.relative(ordner, p)] = createHash("sha256").update(await readFile(p)).digest("hex").slice(0, 16);
      }
    }
    await lauf(ordner);
    return aus;
  }
  /** Bremsen-, Takt-, Sitzungs- und Protokolldateien ändern sich bei jedem Aufruf. */
  /* centric-sitzungen/skbindung: die Bindung der Schlüsselepoche erneuert jeder Start mit Absicht (schluesselepoche.mjs). */
  const fluechtig = (rel) => /(^|\/)(centric-takt|centric-sitzungen|\.prozess|bremse|bremsen|sitzung|sitzungen|protokoll|spur|last|lastbremse|zaehler|takt)[^/]*(\/|$)/i.test(rel);
  const ohneKennung = (rel) => decodeURIComponent(rel).replace(/r-[a-z0-9]{16}/g, "RAUM").replace(/[0-9a-f]{24,}/g, "…");
  const R = {};   // art → { bestand, codes: { LT, L2, PL, MA }, T: {…} }
  /** Gespeicherter Inhalt eines Raums (Kern und Monatsscherben, ohne Standhistorie) — auch Serverfelder. */
  async function ablageBild(art) {
    const ord = path.join(DATEN, "centric");
    const raum = encodeURIComponent(R[art].bestand);
    /** @type {Record<string, any>} */
    const aus = {};
    for (const n of await readdir(ord)) {
      const name = decodeURIComponent(n).replace(/\.json$/, "");
      if (!n.includes(raum) || !/^(kern|scherbe):/.test(name)) continue;
      aus[name.replace(R[art].bestand, "RAUM")] = JSON.parse(await readFile(path.join(ord, n), "utf8")).daten;
    }
    return aus;
  }
  async function gespeichert(art) {
    const b = await ablageBild(art);
    const kern = b["kern:RAUM"];
    const m = kern && Array.isArray(kern.mandanten) ? JSON.parse(JSON.stringify(kern.mandanten[0])) : null;
    if (!m) return null;
    for (const [k, v] of Object.entries(b)) if (k.startsWith("scherbe:") && v && v.felder)
      for (const [f, w] of Object.entries(v.felder)) m[f] = { ...(m[f] || {}), ...(w || {}) };
    return m;
  }
  const ERLAUBT_ABLAGE = [/\/metadata/, "/kern:RAUM/stand", "/kern:RAUM/mandanten/0/protokoll", "/kern:RAUM/mandanten/0/nachrichten"];

  /* ---------------------------- Testdaten ------------------------------ */
  const MARKE = "ZZ-W68";
  const GRUND = "Synthetischer Prüfbetrieb W68 Datenverträglichkeit – keine Buchung, keine Rechnung";
  const person = (id, rolle, nr) => ({ id, vorname: "ZZ", nachname: `W68-${id}`, rolle, personalnummer: nr, wochenstunden: 39,
    bereich: rolle === "mitarbeiter" ? "e1" : "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const plan = {};
  for (let t = 1; t <= 30; t++) { const d = `2026-11-${String(t).padStart(2, "0")}`; if (t % 7 !== 0) { plan[`a1|${d}`] = "F"; plan[`l1|${d}`] = "F"; } }
  for (let t = 1; t <= 31; t++) { const d = `2026-10-${String(t).padStart(2, "0")}`; if (t % 7 !== 0) plan[`a1|${d}`] = "F"; }
  for (let t = 1; t <= 30; t++) { const d = `2026-09-${String(t).padStart(2, "0")}`; if (t % 7 !== 0) plan[`a1|${d}`] = "F"; }
  const stempelSaat = {}, erfassungSaat = {};
  const STEMPELTAGE = [["a1", "2026-09-14"], ["a1", "2026-10-12"], ["a1", "2026-11-10"], ["a1", "2026-11-11"], ["a1", "2026-11-12"],
    ["l1", "2026-11-13"], ["a1", "2026-11-17"], ["a1", "2026-11-18"], ["a1", "2026-11-19"], ["a1", "2026-12-01"], ["a1", "2026-12-02"], ["a1", "2026-12-03"]];
  for (const [pid, d] of STEMPELTAGE) {
    stempelSaat[`${pid}|${d}`] = { start: "06:02", startAm: `${d}T05:02:00.000Z`, ende: "14:01", endeAm: `${d}T13:01:00.000Z` };
    erfassungSaat[`${pid}|${d}`] = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
  }
  const betrieb = (art) => ({
    id: `zzw68-${art}`, name: `${MARKE} ${art}`, status: "aktiv", einstellungen: { ruhezeit: 11 },
    ...(art === "pflege" ? { pakete: ["pflege"], preisgestaltung: { pilot: { seit: "2026-12-04", von: "Betreiber", grund: GRUND } } } : {}),
    einheitLabel: "Bereich", einheiten: [{ id: "e1", name: `${MARKE} Einheit` }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    qualifikationen: [{ id: "q1", name: "Fachkraft (synthetisch)", fachkraft: true }], betriebsmittel: [], kompetenzen: [],
    personen: [person("l1", "leitung", "W68-001"), person("l2", "leitung", "W68-006"), person("p1", "planer", "W68-002"),
      person("a1", "mitarbeiter", "W68-003"), person("a2", "mitarbeiter", "W68-004")],
    abweichungen: { ...plan }, abwesenheiten: [{ id: "abw1", personId: "a2", von: "2026-11-02", bis: "2026-11-06", art: "urlaub" }],
    einstempeln: { ...stempelSaat }, erfassung: { ...erfassungSaat }, anfragen: [], nachrichten: [], protokoll: [] });

  const ARTEN = ["pflege", "basis"];
  /* W83 P6 (4): ein eigenes Schichtmodell und eine künftige Fassung (Monatserster nach dem Prüftag). */
  const MODELL_W83 = { id: "mW83", name: `${MARKE} Modell`, tage: ["F", "S", "-"] };
  const FASSUNG_W83 = { gueltigAb: "2027-03-01", tage: ["S", "S", "-"] };
  /** @type {Record<string, any>} */
  const FASSUNGEN_NEU = {};
  const ROLLEN = ["LT", "L2", "PL", "MA"];
  const lesen = (art, wer = "LT") => http("/api/bestand", { token: R[art].T[wer] });
  const betriebVon = (r) => (r.d.bestand && Array.isArray(r.d.bestand.mandanten) ? r.d.bestand.mandanten[0] : null);
  async function schreiben(art, wer, aendern) {
    const r = await lesen(art, wer);
    if (r.status !== 200 || !betriebVon(r)) return { status: r.status, text: `lesen: ${r.text}`, d: {} };
    const b = JSON.parse(JSON.stringify(r.d.bestand));
    aendern(b.mandanten[0]);
    return http("/api/bestand", { methode: "PUT", token: R[art].T[wer], rumpf: { bestand: b, etag: r.d.etag, durch: MARKE } });
  }
  /** Teilspeicherung wie die Oberfläche (POST /api/bestand/teile): eine Planzelle. */
  async function teilSchreiben(art, wer, k, neu) {
    const r = await lesen(art, wer);
    const m = betriebVon(r);
    if (r.status !== 200 || !m || !r.d.teile) return { status: r.status, text: `lesen: ${r.text} (teile: ${!!(r.d && r.d.teile)})`, d: {} };
    return http("/api/bestand/teile", { methode: "POST", token: R[art].T[wer], rumpf: { format: 1, epoche: r.d.teile.epoche, durch: MARKE,
      anfrage: `w68${randomBytes(8).toString("hex")}`, zellen: [{ feld: "abweichungen", k, alt: (m.abweichungen || {})[k] ?? null, neu }] } });
  }
  /** Sitzungen weiter gültig? Sonst neu anmelden (gezählt). */
  async function sitzungenPruefen(arten = ARTEN) {
    let gueltig = 0, neu = 0, fehl = 0;
    for (const art of arten) for (const k of ROLLEN) {
      const r = await http("/api/bestand", { token: R[art].T[k] });
      if (r.status === 200) { gueltig++; continue; }
      const a = await anmelden(R[art].codes[k]);
      if (a.status === 200) { R[art].T[k] = a.d.token; neu++; } else fehl++;
    }
    return { gueltig, neu, fehl };
  }
  const momentaufnahme = async () => Object.fromEntries(await Promise.all(ARTEN.map(async (art) => [art, (await lesen(art)).d.bestand || null])));

  const korrektur = (art, wer, personId, datum, start, ende, grund) => http("/api/stempel-korrektur", { methode: "POST", token: R[art].T[wer],
    rumpf: { personId, datum, start, ende, pause: 30, grund } });
  const abschluss = (art, aktion, monat, extra = {}, wer = "LT") => http("/api/monatsabschluss", { methode: "POST", token: R[art].T[wer],
    rumpf: { aktion, monat, trotzPrueffaellen: true, trotzVormonat: true, ...extra } });
  /** Lohnexport wie die Oberfläche: an genau den heutigen Abschluss gebunden (Prüfsumme, Stand, Revision, Zeilen). */
  async function lohnexport(art, aktion, monat, wer) {
    const m = betriebVon(await lesen(art, wer));
    const e = m && m.monatsabschluss && m.monatsabschluss[monat];
    if (!e) return { status: 0, text: "kein Abschluss gelesen", d: {} };
    const zeilen = MA.datevZeilenAbdruck(MA.exportZeilenFuer(m, monat).zeilen);
    const kat = Object.keys(MA.VORMONAT_KATEGORIEN || {})[0];
    return http("/api/monatsabschluss", { methode: "POST", token: R[art].T[wer], rumpf: { aktion, monat, abdruck: e.abdruck, stand: e.stand,
      revision: e.revision ?? 1, zeilen, trotzVormonat: true, ...(kat ? { vormonatKategorie: kat } : {}),
      vormonatGrund: "Vormonate im synthetischen Prüfbetrieb W68 bewusst offen" } });
  }
  /** Lohnexport des Monats im Profil: vierAugen = Freigabe durch `erste`, Bestätigung durch `zweite`; sonst nur Bestätigung. */
  async function exportFreigeben(art, monat) {
    const f = await lohnexport(art, "lohnexport-freigeben", monat, "LT");
    pruefe(`${art}: Lohnexport ${monat} freigegeben (erste Leitung)`, f.status === 200, `Status ${f.status} ${f.text}`);
  }
  async function exportBestaetigen(art, monat, wer) {
    const b = await lohnexport(art, "lohnexport", monat, wer);
    pruefe(`${art}: Lohnexport ${monat} bestätigt${VIER_AUGEN ? " (zweite Leitung)" : ""}`, b.status === 200, `Status ${b.status} ${b.text}`);
    if (VIER_AUGEN) {
      const m = await gespeichert(art);
      const le = m && m.monatsabschluss && m.monatsabschluss[monat] && m.monatsabschluss[monat].lohnexport;
      pruefe(`${art}: Vier-Augen-Vermerk am Export ${monat} (Freigabe l1, Bestätigung l2)`,
        !!(le && le.freigabe && le.freigabe.wer && le.freigabe.wer.personId === "l1" && le.wer && le.wer.personId === "l2"), JSON.stringify(le && { f: le.freigabe && le.freigabe.wer, w: le.wer }));
    }
  }
  async function selbeLeitungWirdAbgewiesen(art, monat) {
    if (!VIER_AUGEN) return;
    const s = await lohnexport(art, "lohnexport", monat, "LT");
    pruefe(`${art}: Bestätigung ${monat} durch die freigebende Leitung abgewiesen`, s.status === 409, `Status ${s.status} ${s.text}`);
  }
  async function antragUndEntscheidung(art, datum) {
    const a = await http("/api/korrektur-antrag", { methode: "POST", token: R[art].T.MA,
      rumpf: { datum, start: "05:55", ende: "14:20", pause: 30, grund: "Übergabe dauerte länger (synthetisch)" } });
    if (a.status !== 200) return { a, e: null };
    const m = betriebVon(await lesen(art));
    const id = m && m.einstempeln && m.einstempeln[`a1|${datum}`] && (m.einstempeln[`a1|${datum}`].antraege || []).at(-1)?.id;
    const e = await http("/api/korrektur-entscheiden", { methode: "POST", token: R[art].T.LT,
      rumpf: { personId: "a1", datum, antragId: id, entscheidung: "genehmigt" } });
    return { a, e };
  }

  let bildVorher = null, zustandVorher = null;
  async function phaseEnde() { bildVorher = await momentaufnahme(); await stoppen(); zustandVorher = await dateiStand(ZUSTAND); }
  /** Phasenbeginn: Dateien vollständig, Lesen ohne Verlust gegenüber `vergleich` (Vorgabe: Ende der vorigen Phase). */
  async function phaseBeginn(baum, name, vergleich = bildVorher, erlaubtLesen = []) {
    const dateienStart = await dateiStand(DATEN);
    const zustandStart = await dateiStand(ZUSTAND);
    await starten(baum, name);
    console.log(`\n${name}`);
    const nachStart = await dateiStand(DATEN);
    const zNachStart = await dateiStand(ZUSTAND);
    const weg = Object.keys(dateienStart).filter((k) => !(k in nachStart));
    const geaendert = Object.keys(dateienStart).filter((k) => k in nachStart && nachStart[k] !== dateienStart[k] && !fluechtig(k));
    const sitzungsDateien = Object.keys(dateienStart).filter((k) => k in nachStart && nachStart[k] !== dateienStart[k] && /centric-sitzungen/.test(k));
    if (sitzungsDateien.length) befund("vom Start erneuert (Sitzungsablage)", sitzungsDateien.map(ohneKennung));
    pruefe("Start löscht keine Datei der Ablage", weg.length === 0, weg.join(", "));
    pruefe("Start allein ändert keine Raum- oder Kontodatei", geaendert.length === 0, geaendert.map(ohneKennung).join(", "));
    const angelegt = Object.keys(nachStart).filter((k) => !(k in dateienStart) && !fluechtig(k));
    befund("vom Start neu angelegte Dateien der Ablage", angelegt.length ? angelegt.map(ohneKennung) : "keine");
    const zWeg = Object.keys(zustandStart).filter((k) => !(k in zNachStart));
    const zGeaendert = Object.keys(zustandStart).filter((k) => k in zNachStart && zNachStart[k] !== zustandStart[k]);
    pruefe("Start löscht keine Datei in zustand/", zWeg.length === 0, zWeg.join(", "));
    befund("zustand/ beim Start: Dateien / vom Start geändert", { dateien: Object.keys(zNachStart).map(ohneKennung), geaendert: zGeaendert.map(ohneKennung) });
    const s = await sitzungenPruefen();
    pruefe("Anmeldung aller Rollen (Sitzung weiter gültig oder Code neu)", s.fehl === 0, JSON.stringify(s));
    befund("Sitzungen der vorigen Phase gültig", `${s.gueltig} von ${ARTEN.length * ROLLEN.length}${s.neu ? `, ${s.neu} neu angemeldet` : ""}`);
    const bild = await momentaufnahme();
    for (const art of ARTEN) {
      const v = verluste(vergleich[art], bild[art], erlaubtLesen);
      pruefe(`Lesen ${art}: Stand ${vergleich === bildVorher ? "der vorigen Phase" : "der Sicherung"} ohne Verlust`, v.length === 0, JSON.stringify(v.slice(0, 8)));
      const neu = unterschiede(vergleich[art], bild[art]).filter((u) => u.art === "neu");
      if (neu.length) befund(`Lesen ${art}: beim Lesen ergänzte Felder`, neu.map((u) => u.pfad).slice(0, 12));
    }
    return bild;
  }
  /** F4: 403 SELBSTKORREKTUR, Stempel und Ist-Zeit unverändert. */
  async function selbstkorrekturAbgewiesen(art, ende, name) {
    const bild = async () => { const m = (await gespeichert(art)) || {}; return JSON.stringify([m.einstempeln?.["l1|2026-11-13"] ?? null, m.erfassung?.["l1|2026-11-13"] ?? null]); };
    const vor = await bild();
    const r = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", ende, "Eigene Zeit nachgetragen (synthetisch)");
    pruefe(name, r.status === 403 && r.d.code === "SELBSTKORREKTUR" && (await bild()) === vor, `Status ${r.status} ${r.text}`);
  }
  const selbstfreigabeDa = (m) => !!(m && m.einstempeln && m.einstempeln["l1|2026-11-13"]
    && (m.einstempeln["l1|2026-11-13"].korrekturen || []).some((x) => x && x.selbstfreigabe === true));
  /** F4: Die zweite Leitung l2 wird „alte entscheidende Person“ — Person (angelegtAm), persönlicher Code (angelegt) und sein
      zweiter Faktor (aktiviert) 60 Tage vordatiert, wie pruefungen/entscheidende-alt.mjs. Nur Wegwerfablage, Server gestoppt;
      mit den Bibliotheken des alten Stands (die Ablage bleibt eine des alten Stands). */
  async function zweiteLeitungAltern() {
    const vorher = { CENTRIC_DATEN: process.env.CENTRIC_DATEN, CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE, CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER };
    Object.assign(process.env, { CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER });
    try {
      const alt = (rel) => import(pathToFileURL(path.join(ALT, rel)).href);
      const { getStore } = await alt("server/lib/ablage.mjs");
      const K = await alt("server/lib/konten.mjs");
      const BZ = await alt("server/lib/betreiber-zweifaktor.mjs");
      const B = await alt("server/lib/bestand.mjs");
      const store = () => getStore({ name: "centric", consistency: "strong" });
      const am = new Date(Date.now() - 60 * 86400000).toISOString();
      const konten = await K.alleKonten(store());
      let n = 0;
      for (const art of ARTEN) {
        const raum = R[art].bestand;
        for (const [schl, k] of Object.entries(konten)) {
          if (!k || k.bestand !== raum || String(k.person) !== "l2") continue;
          await K.kontoSchreiben(store(), schl, { ...k, angelegt: am });
          const fk = `zweifaktor:${BZ.rollenZweifaktorId(schl)}`;
          const f = await store().get(fk, { type: "json" });
          if (f && f.stand === "aktiv") { await store().setJSON(fk, { ...f, aktiviert: am }); n++; }
        }
        const g = await B.bestandLesen(store(), raum);
        const b = g.bestand;
        b.mandanten[0].personen = b.mandanten[0].personen.map((x) => (x.id === "l2" ? { ...x, angelegtAm: "2020-01-01T00:00:00.000Z" } : x));
        await B.bestandSchreiben(store(), raum, b, { durch: MARKE });
      }
      pruefe("Zweite Leitung l2 als alte entscheidende Person eingerichtet (Person, Code und Faktor ≥ 30 Tage; synthetisch)", n === ARTEN.length, `Faktoren ${n}`);
    } finally {
      for (const [k, v] of Object.entries(vorher)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
  /* ------------------------- W249: Altbestand und W248 -------------------- */
  const selbstAnzahl = (m) => ((m && m.einstempeln && m.einstempeln["l1|2026-11-13"] && m.einstempeln["l1|2026-11-13"].korrekturen) || [])
    .filter((x) => x && x.selbstfreigabe === true).length;
  /** Am ALT-Stand 5b70b60a entstehen keine Selbstfreigaben und keine ungültige Mindestgruppe mehr; die Produktion trägt sie
      als Altbestand. Deshalb: ALT anhalten, mit den Bibliotheken von ALT in die Wegwerfablage schreiben, ALT neu starten. */
  async function altbestandLegen(art, aendern) {
    const name = stand;
    await stoppen();
    await mitAblage(ALT, {}, async (store, lib) => {
      const B = await lib("server/lib/bestand.mjs");
      const g = await B.bestandLesen(store(), R[art].bestand);
      g.bestand.mandanten[0] = await aendern(g.bestand.mandanten[0], lib);
      await B.bestandSchreiben(store(), R[art].bestand, g.bestand, { durch: MARKE });
    });
    await starten(ALT, name);
  }
  /** Zwei Selbstfreigaben von l1 auf der eigenen Zeit: Ereignisform von ALT (korrekturAnhaengen durch l2), dann Person und
      Kennzeichen wie vor F4. */
  const selbstfreigabenLegen = (art) => altbestandLegen(art, async (m, lib) => {
    const { korrekturAnhaengen } = await lib("server/lib/stempelintegritaet.mjs");
    let aus = m;
    for (const [i, ende] of [[1, "14:07"], [2, "14:09"]]) {
      const r = korrekturAnhaengen(aus, { personId: "l1", datum: "2026-11-13", start: "06:00", ende, pause: 30, grund: "Eigene Zeit nachgetragen (synthetisch, Altbestand)" },
        { personId: "l2", name: MARKE, rolle: "leitung" }, new Date(), `kalt${i}`);
      if (!r.mandant) throw new Error(`Altbestand nicht anlegbar: ${r.grund}`);
      const k = r.mandant.einstempeln["l1|2026-11-13"].korrekturen.at(-1);
      k.wer = { ...k.wer, personId: "l1" }; k.selbstfreigabe = true;
      aus = r.mandant;
    }
    return aus;
  });
  const W248 = "pflege", AUSGESCHIEDEN = { status: "ausgeschieden", austritt: "2010-01-31" };
  const personVon = (m, id) => ((m && m.personen) || []).find((x) => x && x.id === id) || null;
  const fruehere = (m, id) => (personVon(m, id) || {}).frueherePersonalnummern || [];
  const hatFeld = (m, id) => Object.prototype.hasOwnProperty.call(personVon(m, id) || {}, "frueherePersonalnummern");
  const nummerSetzen = (id, nr) => schreiben(W248, "LT", (m) => { personVon(m, id).personalnummer = nr; });
  /** Sichtbarkeit: Beschäftigte sehen die früheren Nummern nie; Planung höchstens dort, wo sie die Personalnummer selbst sieht. */
  async function nummernSicht(name) {
    const [pl, ma] = await Promise.all(["PL", "MA"].map((w) => lesen(W248, w)));
    const mehr = ((betriebVon(pl) || {}).personen || []).filter((x) => x.frueherePersonalnummern && x.personalnummer === undefined).map((x) => x.id);
    pruefe(name, pl.status === 200 && ma.status === 200 && !!betriebVon(ma) && !JSON.stringify(ma.d.bestand).includes("frueherePersonalnummern") && mehr.length === 0,
      JSON.stringify({ status: [pl.status, ma.status], ma: JSON.stringify(ma.d.bestand || {}).includes("frueherePersonalnummern"), mehr }));
    befund(`${name} — Planung erhält die Liste`, JSON.stringify(pl.d.bestand || {}).includes("frueherePersonalnummern"));
  }
  /** Gespeicherte Listen aller Personen (ALT liefert das ihm unbekannte Feld nicht aus — geprüft wird die Ablage). */
  const listen = async () => JSON.stringify((((await gespeichert(W248)) || {}).personen || []).filter((x) => x.frueherePersonalnummern).map((x) => [x.id, x.frueherePersonalnummern]));
  let listenNeu = null;
  const NUR_ABLAGE = REGELN_IN_ALT ? [/^\/mandanten\/0\/personen\/\d+\/frueherePersonalnummern$/] : [];
  /** Löschlauf über das Produkt (Vorschau, dann Bestätigung); nur mit CENTRIC_TEILSPEICHERUNG. */
  async function loeschlaufAusfuehren() {
    await frischeLeitung(W248);
    const v = await http("/api/loeschlauf", { methode: "POST", token: R[W248].T.LT, rumpf: { vorschau: true } });
    if (v.status !== 200 || !v.d.kennung) return v;
    return http("/api/loeschlauf", { methode: "POST", token: R[W248].T.LT, rumpf: { bestaetigt: v.d.kennung } });
  }
  /** Person ausgeschieden anlegen und umnummerieren: entsteht eine Liste früherer Nummern. */
  async function ausgeschiedeneAnlegen(id, alt, neu) {
    const a = await schreiben(W248, "LT", (m) => { m.personen.push({ ...person(id, "mitarbeiter", alt), ...AUSGESCHIEDEN }); });
    const b = await nummerSetzen(id, neu);
    pruefe(`W248: ${id} (ausgeschieden) umnummeriert, NEU führt die frühere Nummer`, a.status === 200 && b.status === 200 && fruehere(await gespeichert(W248), id).length === 1,
      `Status ${a.status}/${b.status} ${a.text} ${b.text}`);
  }
  const PRODUKTSICHERUNG = { marke: null, stempel: null };

  /* ------------------------- W114: Rückweglücken ------------------------- */
  /** Bibliotheken eines Stands direkt auf der Wegwerfablage (Server gestoppt), wie zweiteLeitungAltern. */
  async function mitAblage(baum, extra, fn) {
    const setzen = { CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, ...extra };
    const vorher = Object.fromEntries(Object.keys(setzen).map((k) => [k, process.env[k]]));
    Object.assign(process.env, setzen);
    try {
      const { getStore } = await import(pathToFileURL(path.join(baum, "server/lib/ablage.mjs")).href);
      return await fn(() => getStore({ name: "centric", consistency: "strong" }), (rel) => import(pathToFileURL(path.join(baum, rel)).href));
    } finally {
      for (const [k, v] of Object.entries(vorher)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
  const W114 = "basis";                     // Betrieb für F13/F15, F16 und A-6
  const F16 = { geheim: null, hash: null, eintrag: null, buch: null };
  const F1O = { code: null, monat: "2026-08", alt: null };   // W117: Leitungszugang ohne Person
  const feedAbrufen = () => http(`/kalender/feed/${F16.geheim}.ics`);
  const feedDateiDa = async () => (await readdir(path.join(DATEN, "centric"))).some((n) => decodeURIComponent(n).replace(/\.json$/, "") === `feed:${F16.hash}`);
  const buchStand = async () => { const d = await dateiStand(ZUSTAND); return d["zugang-widerrufe.json"] || null; };
  /** F1: der Platzhaltercode der Planung aus dem Selbststart (ALT legt ihn mit selbstAngelegt an; NEU erkennt ihn). */
  async function platzhalterAbschluss(aktion, extra = {}) {
    const a = await anmelden(R.selbst.planer);
    if (a.status !== 200) return { status: a.status, text: `Anmeldung ${a.text}`, d: a.d };
    return http("/api/monatsabschluss", { methode: "POST", token: a.d.token, rumpf: { aktion, monat: "2026-11", trotzPrueffaellen: true, trotzVormonat: true, ...extra } });
  }
  /** W117 F1: Abschluss über den Leitungszugang ohne Person (Betrieb basis, Monat 2026-08; unabhängig vom Selbststart). */
  async function ohnePersonAbschluss(aktion) {
    const a = await anmelden(F1O.code);
    /* E-D1: ein gewöhnlicher Leitungscode ohne Person öffnet keine Sitzung (in ALT und NEU) — dann gibt es keinen Abschluss. */
    if (a.status !== 200) return { status: a.status, text: `Anmeldung ${a.text}`, d: a.d, anmeldung: true };
    return http("/api/monatsabschluss", { methode: "POST", token: a.d.token, rumpf: { aktion, monat: F1O.monat, trotzPrueffaellen: true, trotzVormonat: true } });
  }
  /** abgewiesen: keine Sitzung (E-D1, 403 bei der Anmeldung) oder 403 ABSCHLUSS_PERSON_FEHLT */
  const ohnePersonAbgewiesen = (f) => f.status === 403 && (f.anmeldung === true || f.d.code === "ABSCHLUSS_PERSON_FEHLT");
  const ohnePersonStand = async () => { const m = await gespeichert(W114); return JSON.stringify((m && m.monatsabschluss) || null); };
  async function selbstAbschluss() {
    let r = await http("/api/bestand", { token: R.selbst.T });
    if (r.status !== 200) { const a = await anmelden(R.selbst.code); R.selbst.T = a.d.token; r = await http("/api/bestand", { token: R.selbst.T }); }
    const m = betriebVon(r);
    return JSON.stringify((m && m.monatsabschluss) || null);   // alle Monate: auch ein Nachbarmonat darf sich nicht ändern
  }
  /** F13/F15: Sicherung und Wiederherstellung über das Produkt, mit frischer Anmeldung der Leitung (frisch(s)). */
  async function frischeLeitung(art) { const a = await anmelden(R[art].codes.LT); if (a.status === 200) R[art].T.LT = a.d.token; return a.status; }
  async function sicherungAnlegen(art) {
    await frischeLeitung(art);
    return http("/api/sicherung", { methode: "POST", token: R[art].T.LT, rumpf: {} });
  }
  async function wiederherstellen(art, marke) {
    await frischeLeitung(art);
    const g = await lesen(art);
    return http("/api/wiederherstellen", { methode: "POST", token: R[art].T.LT, rumpf: { marke, etag: g.d.etag } });
  }
  const istVon = (m, k) => JSON.stringify((m && m.erfassung && m.erfassung[k]) || null);
  const stempelVon = (m, k) => JSON.stringify((m && m.einstempeln && m.einstempeln[k] && { s: m.einstempeln[k].start, e: m.einstempeln[k].ende }) || null);
  const F13 = { tag: "a1|2026-12-03", ohne: "a2|2026-12-02", merker: "a2|2027-01-15", marke: null };   // tag: gestempelt; ohne: ungestempelte Ist-Zeit
  const OHNE_STEMPEL = { start: "06:00", ende: "12:00", bestaetigt: true, grund: "Ungestempelt nachgetragen (synthetisch, W114)" };
  const kgVon = (m) => (m && m.einstellungen ? m.einstellungen.kleingruppeK : undefined);

  const verlaufVon = (m, monat) => ((m && m.monatsabschluss && m.monatsabschluss[monat] && m.monatsabschluss[monat].verlauf) || [])
    .map((x) => `${x.art || x.aktion || "?"}${x.selbstfreigaben ? `:${x.selbstfreigaben}` : ""}`);

  console.log(`W68 Datenverträglichkeit — ALT-Stand ${ALT_STAND}, Profil ${PROFIL}, NODE_ENV=${MODUS}, Schalter: ${Object.keys(SCHALTER).map((k) => `${k}=${SCHALTER[k]}`).join(" ") || "keine"}`);
  try {
    /* ============================ Phase 1: ALT ============================ */
    await starten(ALT, "Phase 1 ALT (Live-Stand)");
    console.log("\nPhase 1 ALT (Live-Stand)");
    if (MODUS === "production") {
      const v = await verwalterFaktor();
      if (!pruefe("Verwalterfaktor eingerichtet, Nachweis ausgestellt (production)", !!verwalter.nachweis, `Status ${v.status} ${v.text}`)) throw new Error("Abbruch");
    }
    const e = await http("/einrichten", { methode: "POST", kopf: verwalterKopf(), rumpf: { verwaltung: ADMIN, name: `${MARKE} Betreiber`, bestand: "neu",
      rolle: "betreiber", person: null, betrieb: 0 } });
    if (!pruefe("Betreiberzugang über /einrichten", e.status === 200 && !!e.d.zugangscode, `Status ${e.status} ${e.text}`)) throw new Error("Abbruch");
    const BC = e.d.zugangscode;
    const an = await anmelden(BC);
    let BT = an.d.token;
    if (!pruefe(`Betreiber angemeldet${faktoren.has(BC) ? " mit eingerichtetem zweitem Faktor" : ""}`, an.status === 200 && !!BT, `Status ${an.status} ${an.text}`)) throw new Error("Abbruch");
    if (MODUS === "production") pruefe("Betreiber braucht in production den zweiten Faktor", faktoren.has(BC));
    for (const art of ARTEN) {
      const r = await http("/api/bestand-anlegen", { methode: "POST", token: BT,
        rumpf: { neu: true, inhalt: { version: 9, stand: 1, session: null, mandanten: [betrieb(art)] } } });
      if (!pruefe(`Muster-Betrieb ${art} über die API angelegt`, r.status === 200 && !!r.d.bestand, `Status ${r.status} ${r.text}`)) throw new Error("Abbruch");
      const z = await http("/api/zugaenge", { methode: "POST", token: BT, rumpf: { bestand: r.d.bestand,
        ...(faktoren.has(BC) ? { zweifaktor: await naechsterCode(faktoren.get(BC)) } : {}),
        eintraege: [...[["leitung", "l1"], ["leitung", "l2"], ["mitarbeiter", "a1"]].map(([rolle, personId]) => ({ rolle, personId, name: `${MARKE} ${art} ${rolle} ${personId}` })),
          /* W117 F1: im selben Aufruf (danach ist der Kundenraum für neue Betreiberzugänge gesperrt) ein Leitungszugang ohne
             Person, wie LP §13.2 F1 (von BE ausgestellt, vor der Einladung). */
          ...(art === W114 ? [{ rolle: "leitung", name: `${MARKE} ${W114} Leitung ohne Person` }] : [])] } });
      const cs = (z.d.zugaenge || []).map((x) => merken(x.code));
      const soll = art === W114 ? 4 : 3;
      if (!pruefe(`Zugänge ${art} über /api/zugaenge (Leitung ×2, Beschäftigte${art === W114 ? ", Leitung ohne Person" : ""})`, z.status === 200 && cs.length === soll, `Status ${z.status} ${z.text}`)) throw new Error("Abbruch");
      if (art === W114) F1O.code = cs[3];
      R[art] = { bestand: r.d.bestand, codes: { LT: cs[0], L2: cs[1], MA: cs[2] }, T: {} };
      for (const k of ["LT", "L2", "MA"]) { const a = await anmelden(R[art].codes[k]); R[art].T[k] = a.d.token; }
      /* Persönlicher Code der Planung über die Einladung der Leitung (WP-18), bestätigt mit dem Code der Leitung. */
      const ei = await http("/api/einladung", { methode: "POST", token: R[art].T.LT, rumpf: { personId: "p1", bestaetigung: { zugangscode: R[art].codes.LT } } });
      const ea = ei.status === 200 ? await http("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: ei.d.einladung } }) : ei;
      pruefe(`${art}: Einladung der Planung ausgestellt und angenommen`, ei.status === 200 && ea.status === 200 && !!ea.d.zugangscode, `Status ${ei.status}/${ea.status} ${ea.text}`);
      R[art].codes.PL = ea.d.zugangscode;
      const ap = await anmelden(R[art].codes.PL); R[art].T.PL = ap.d.token;
      /* F4: Die zweite Leitung richtet ihren zweiten Faktor freiwillig ein (nach Phase 1 vordatiert, zweiteLeitungAltern). */
      pruefe(`${art}: zweite Leitung richtet den zweiten Faktor ein`, await faktorEinrichten(art, "L2"));
      pruefe(`Anmeldung ${art}: vier Zugänge`, ROLLEN.every((k) => R[art].T[k]), JSON.stringify(ROLLEN.map((k) => !!R[art].T[k])));
      if (MODUS === "production") befund(`${art}: Zugänge mit eingerichtetem zweitem Faktor`, ROLLEN.filter((k) => faktoren.has(R[art].codes[k])));
    }
    if (SELBSTSTART) {
      /* SELBSTSTART-1: Der Selbststart verlangt die Zustimmung zum freigegebenen Rechtstextstand und ist ohne ihn geschlossen.
         CENTRIC_EINWILLIGUNG_STAND=<Stand> gibt sie mit (nur für Prüfstände mit offener Anlage; ein alter Stand ohne die Prüfung
         nimmt den Zusatz ohne Wirkung an). Bleibt der Selbststart zu, sinkt die Abdeckung (F1, Selbststart-Betrieb): das steht
         laut im Protokoll und unter den übersprungenen Punkten, nicht nur als Nebensatz. */
      const stand = process.env.CENTRIC_EINWILLIGUNG_STAND || "";
      const st = await http("/starten", { methode: "POST", rumpf: { name: `${MARKE} Selbststart`, branche: "pflege",
        ...(stand ? { einwilligung: { stand, texte: ["agb", "datenschutz"] } } : {}) } });
      befund("Selbststart (/starten) im alten Stand", `Status ${st.status}${st.status === 200 ? ", Raum angelegt" : ` ${st.text}`}`);
      if (st.status !== 200) {
        ueberspringe("Selbststart-Betrieb (Anlage, Anmeldung, Lesen, Zurückspielen, F1 Platzhalter-Abschluss)",
          `/starten antwortet ${st.status}: ${stand ? "Zustimmung abgelehnt oder Anlage zu" : "ohne CENTRIC_EINWILLIGUNG_STAND keine Zustimmung gesendet, Anlage ggf. zu (Rechtstextstand nicht freigegeben)"}`);
        console.log("  ACHTUNG: Abdeckung verringert — der Selbststart-Betrieb fehlt in diesem Lauf (SELBSTSTART-1).");
      }
      if (st.status === 200 && (st.d.raum || st.d.bestand)) {
        R.selbst = { bestand: st.d.raum || st.d.bestand };
        const codes = Array.isArray(st.d.zugaenge) ? st.d.zugaenge.map((x) => merken(x.code)) : [merken(st.d.zugangscode || st.d.code)].filter(Boolean);
        R.selbst.code = codes[0] || null;
        /* W114 F1: der Code der Planung aus dem Selbststart ist ein Platzhaltercode (selbstAngelegt, nicht Leitung). */
        R.selbst.planer = Array.isArray(st.d.zugaenge) ? ((st.d.zugaenge.find((x) => x && x.rolle === "planer") || {}).code || null) : null;
        const sa = R.selbst.code ? await anmelden(R.selbst.code) : { status: 0, text: "kein Code" };
        pruefe("Selbststart-Betrieb: Anmeldung mit dem ausgegebenen Code", sa.status === 200, `Status ${sa.status} ${sa.text}`);
        R.selbst.T = sa.d && sa.d.token;
        R.selbst.bild = R.selbst.T ? (await http("/api/bestand", { token: R.selbst.T })).d.bestand : null;
      }
    }
    for (const art of ARTEN) {
      const p = await schreiben(art, "PL", (m) => { for (let t = 1; t <= 18; t++) m.abweichungen[`a2|2026-12-${String(t).padStart(2, "0")}`] = "S"; });
      pruefe(`${art}: Plan Dezember per PUT (Planung)`, p.status === 200, `Status ${p.status} ${p.text}`);
      if (TEILWEG) {
        const t = await teilSchreiben(art, "PL", "a2|2026-12-19", "S");
        pruefe(`${art}: Planzelle über die Teilspeicherung (/api/bestand/teile)`, t.status === 200, `Status ${t.status} ${t.text}`);
      }
      for (const [d, s, en] of [["2026-10-12", "06:00", "14:05"], ["2026-11-10", "06:01", "14:03"], ["2026-11-11", "05:58", "14:00"], ["2026-11-12", "06:00", "14:00"]]) {
        const k = await korrektur(art, "LT", "a1", d, s, en, "Nachtrag laut Dienstbuch (synthetisch)");
        pruefe(`${art}: Stempelkorrektur a1 ${d}`, k.status === 200, `Status ${k.status} ${k.text}`);
      }
      const ae = await antragUndEntscheidung(art, "2026-11-11");
      pruefe(`${art}: Korrekturantrag und Entscheidung`, ae.a.status === 200 && ae.e && ae.e.status === 200, `Antrag ${ae.a.status} ${ae.a.text} Entscheidung ${ae.e && ae.e.status} ${ae.e && ae.e.text}`);
      if (REGELN_IN_ALT) {
        await selbstkorrekturAbgewiesen(art, "14:10", `${art}: ALT weist die Selbstkorrektur der Leitung ab (403 SELBSTKORREKTUR), nichts geändert`);
        await selbstfreigabenLegen(art);
        const m1 = await gespeichert(art), l1 = betriebVon(await lesen(art));
        pruefe(`${art}: Altbestand mit zwei Kennzeichen selbstfreigabe in der Ablage von ALT gespeichert und von ALT ausgeliefert`,
          selbstAnzahl(m1) === 2 && selbstAnzahl(l1) === 2, `Ablage ${selbstAnzahl(m1)}, Lesen ${selbstAnzahl(l1)}`);
      } else {
        /* F4: im alten Stand korrigiert die Leitung ihre eigene Zeit selbst (alte Regel, Kennzeichen selbstfreigabe). */
        const s1 = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", "14:10", "Eigene Zeit nachgetragen (synthetisch)");
        pruefe(`${art}: ALT nimmt die Selbstkorrektur der Leitung an (alte Regel)`, s1.status === 200, `Status ${s1.status} ${s1.text}`);
        pruefe(`${art}: Kennzeichen selbstfreigabe von ALT gespeichert`, selbstfreigabeDa(await gespeichert(art)));
      }
      const ab = await abschluss(art, "abschliessen", "2026-10");
      pruefe(`${art}: Monatsabschluss 2026-10`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      if (VIER_AUGEN) { await exportFreigeben(art, "2026-10"); await selbeLeitungWirdAbgewiesen(art, "2026-10"); }
    }
    {
      /* W114 F16: die Beschäftigte richtet in ALT ihren Kalender-Feed ein; nach Phase 1 wird er zum Altfeed (ohne Herkunft). */
      const k = await http("/kalender/einrichten", { methode: "POST", token: R[W114].T.MA, rumpf: {} });
      F16.geheim = k.status === 200 && typeof k.d.geheim === "string" ? merken(k.d.geheim) : null;
      F16.hash = F16.geheim ? createHash("sha256").update(F16.geheim).digest("hex") : null;
      pruefe(`${W114}: Kalender-Feed der Beschäftigten in ALT eingerichtet (F16)`, !!F16.geheim, `Status ${k.status} ${k.text}`);
      if (F16.geheim) { const f = await feedAbrufen(); pruefe(`${W114}: Feed in ALT abrufbar (F16)`, f.status === 200, `Status ${f.status}`); }
    }
    if (REGELN_IN_ALT) {
      const s = await sicherungAnlegen(W248);
      PRODUKTSICHERUNG.marke = s.status === 200 ? s.d.marke : null;
      PRODUKTSICHERUNG.stempel = stempelVon(await gespeichert(W248), "a1|2026-11-10");
      pruefe(`${W248}: Sicherung über das Produkt in ALT (POST /api/sicherung)`, !!PRODUKTSICHERUNG.marke, `Status ${s.status} ${s.text}`);
    }
    await phaseEnde();
    await zweiteLeitungAltern();
    if (F16.hash) {
      /* Altfeed wie vor WP-24: Eintrag ohne Herkunft (nur Wegwerfablage, Server gestoppt, Bibliotheken des alten Stands). */
      const ok = await mitAblage(ALT, {}, async (store) => {
        const e = await store().get(`feed:${F16.hash}`, { type: "json" });
        if (!e) return false;
        delete e.herkunft;
        await store().setJSON(`feed:${F16.hash}`, e);
        F16.eintrag = e;
        return true;
      });
      pruefe(`${W114}: Feed zum Altfeed gemacht (ohne Herkunft, synthetisch; F16)`, ok);
    }
    /* Sicherung: Dateikopie des Ablageverzeichnisses, geschrieben vom alten Stand (zustand/ gehört nie in die Sicherung). */
    await cp(DATEN, SICHERUNG, { recursive: true });
    const bildSicherung = bildVorher;
    const selbstSicherung = R.selbst && R.selbst.bild ? JSON.parse(JSON.stringify(R.selbst.bild)) : null;
    console.log("  (Sicherung der Ablage nach Phase 1 als Dateikopie angelegt)");

    /* ============================ Phase 2: NEU =========================== */
    await phaseBeginn(NEU, "Phase 2 NEU (Auslieferungsstand) auf der Ablage von ALT");
    if (R.selbst && R.selbst.T) {
      const r = await http("/api/bestand", { token: R.selbst.T });
      const v = r.status === 200 ? verluste(R.selbst.bild, r.d.bestand) : [{ art: "fehlt", pfad: `Status ${r.status}` }];
      pruefe("Selbststart-Betrieb: Sitzung gültig, Lesen ohne Verlust", v.length === 0, JSON.stringify(v.slice(0, 6)));
    }
    for (const art of ARTEN) {
      const m0 = betriebVon(await lesen(art));
      pruefe(`${art}: Monatsabschluss 2026-10 aus ALT gelesen`, !!(m0 && m0.monatsabschluss && m0.monatsabschluss["2026-10"] && m0.monatsabschluss["2026-10"].abgeschlossen === true));
      await exportBestaetigen(art, "2026-10", VIER_AUGEN ? "L2" : "LT");
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "LT", (m) => { m.personen.push(person("a3", "mitarbeiter", "W68-005")); m.abweichungen["a3|2026-12-14"] = "F"; });
      pruefe(`${art}: neue Person per PUT`, p.status === 200, `Status ${p.status} ${p.text}`);
      const vA = verluste(vorAblage, await ablageBild(art), ERLAUBT_ABLAGE);
      pruefe(`${art}: Ablage nach dem ersten PUT des neuen Stands ohne Verlust`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      if (TEILWEG) {
        const t = await teilSchreiben(art, "PL", "a2|2026-12-20", "S");
        pruefe(`${art}: Teilspeicherung im neuen Stand`, t.status === 200, `Status ${t.status} ${t.text}`);
      }
      /* F4: NEU lehnt die Selbstkorrektur ab (nichts geändert); die zweite, alte Leitung korrigiert. */
      const vorK = JSON.stringify(((await gespeichert(art)) || {}).einstempeln?.["l1|2026-11-13"] ?? null);
      const k0 = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", "14:12", "Eigene Zeit nachgetragen (synthetisch)");
      pruefe(`${art}: NEU lehnt die Selbstkorrektur der Leitung ab (403 SELBSTKORREKTUR), nichts geändert`,
        k0.status === 403 && k0.d.code === "SELBSTKORREKTUR" && JSON.stringify(((await gespeichert(art)) || {}).einstempeln?.["l1|2026-11-13"] ?? null) === vorK,
        `Status ${k0.status} ${k0.text}`);
      const k1 = await korrektur(art, "L2", "l1", "2026-11-13", "06:00", "14:11", "Korrektur durch die zweite Leitung (synthetisch)");
      pruefe(`${art}: Korrektur der Leitungszeit durch die zweite, alte Leitung`, k1.status === 200, `Status ${k1.status} ${k1.text}`);
      const kl = (((await gespeichert(art)) || {}).einstempeln?.["l1|2026-11-13"]?.korrekturen) || [];
      pruefe(`${art}: Korrektur von l2 gespeichert (ohne selbstfreigabe), Kennzeichen aus ALT erhalten`,
        kl.length >= 2 && kl[kl.length - 1].wer?.personId === "l2" && kl[kl.length - 1].selbstfreigabe !== true && kl.some((x) => x.selbstfreigabe === true)
        && (!REGELN_IN_ALT || (kl.length === 3 && kl.filter((x) => x.selbstfreigabe === true).length === 2)),
        JSON.stringify(kl.map((x) => [x.wer?.personId, !!x.selbstfreigabe])));
      const k2 = await korrektur(art, "LT", "a1", "2026-11-17", "06:00", "14:00", "Nachtrag laut Dienstbuch (synthetisch)");
      pruefe(`${art}: Stempelkorrektur a1 2026-11-17`, k2.status === 200, `Status ${k2.status} ${k2.text}`);
      const ae = await antragUndEntscheidung(art, "2026-11-12");
      pruefe(`${art}: Korrekturantrag und Entscheidung`, ae.a.status === 200 && ae.e && ae.e.status === 200, `Antrag ${ae.a.status} ${ae.a.text} Entscheidung ${ae.e && ae.e.status} ${ae.e && ae.e.text}`);
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Monatsabschluss 2026-11`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      const v2 = ((await gespeichert(art))?.monatsabschluss?.["2026-11"]?.verlauf) || [];
      pruefe(`${art}: NEU zählt die Selbstfreigabe aus ALT im Abschluss 2026-11`, v2.length > 0 && (REGELN_IN_ALT ? v2[v2.length - 1].selbstfreigaben === 2 : v2[v2.length - 1].selbstfreigaben >= 1),
        JSON.stringify(v2.map((x) => x.selbstfreigaben ?? null)));
      const ab9 = await abschluss(art, "abschliessen", "2026-09");
      pruefe(`${art}: Monatsabschluss 2026-09`, ab9.status === 200, `Status ${ab9.status} ${ab9.text}`);
      if (VIER_AUGEN) await exportFreigeben(art, "2026-09");
      const m = await gespeichert(art);
      const a3 = m && m.personen.find((x) => x.id === "a3");
      befund(`${art}: neue Felder nach NEU (gespeichert)`, {
        angelegtAm: !!(a3 && a3.angelegtAm),
        selbstfreigabe: selbstfreigabeDa(m),
        verlauf202611: verlaufVon(m, "2026-11"),
        exportFreigabe202609: !!(m && m.monatsabschluss["2026-09"] && m.monatsabschluss["2026-09"].exportFreigabe),
      });
      /* W83 P6 (4): Schichtmodell mit künftiger Fassung (Betriebsebene); Rückweg und Wiedervorwärts prüfen Phase 3 und 4. */
      const fa = await schreiben(art, "LT", (mm) => { mm.schichtmodelle = [MODELL_W83]; mm.schichtmodellFassungen = { [MODELL_W83.id]: [FASSUNG_W83] }; });
      pruefe(`${art}: Schichtmodell mit künftiger Fassung per PUT (P6 4)`, fa.status === 200, `Status ${fa.status} ${fa.text}`);
      FASSUNGEN_NEU[art] = ((await gespeichert(art)) || {}).schichtmodellFassungen || null;
      pruefe(`${art}: Fassung gespeichert`, !!(FASSUNGEN_NEU[art] && FASSUNGEN_NEU[art][MODELL_W83.id]));
      pruefe(`${art}: Plan, Abwesenheit und Stempel aus ALT weiter da`, !!(m && m.abweichungen["a2|2026-12-01"] === "S" && m.abwesenheiten.some((x) => x.id === "abw1")
        && m.einstempeln["a1|2026-11-10"] && m.erfassung["a1|2026-11-10"]));
    }
    /* ---- W114 in NEU: F1, F16, A-6, Vorbereitung F13/F15 ---- */
    if (R.selbst && R.selbst.planer) {
      const vor = await selbstAbschluss();
      const f1 = await platzhalterAbschluss("abschliessen");
      pruefe("F1: NEU weist den Abschluss über den Platzhaltercode aus ALT ab (403 ABSCHLUSS_PERSON_FEHLT), nichts geändert",
        f1.status === 403 && f1.d.code === "ABSCHLUSS_PERSON_FEHLT" && (await selbstAbschluss()) === vor, `Status ${f1.status} ${f1.text}`);
    } else ueberspringe("F1 Platzhalter-Abschluss in NEU", SELBSTSTART ? "Selbststart ohne Platzhaltercode der Planung" : "ohne CENTRIC_SELBSTSTART kein Platzhaltercode im Profil");
    if (F1O.code) {
      const vor = await ohnePersonStand();
      const f1 = await ohnePersonAbschluss("abschliessen");
      pruefe("F1 (Leitungszugang ohne Person): NEU weist den Abschluss ab (403: keine Sitzung oder ABSCHLUSS_PERSON_FEHLT), nichts geändert",
        ohnePersonAbgewiesen(f1) && (await ohnePersonStand()) === vor, `Status ${f1.status} ${f1.text}`);
    }
    if (F16.eintrag) {
      const f = await feedAbrufen();
      pruefe("F16: Altfeed in NEU ohne Schalter weiter abrufbar (Sperrbuch leer)", f.status === 200, `Status ${f.status}`);
    }
    {
      const k4 = await schreiben(W114, "LT", (mm) => { mm.einstellungen = { ...(mm.einstellungen || {}), kleingruppeK: 4 }; });
      pruefe(`A-6: NEU weist Mindestgruppe 4 ab (422 KLEINGRUPPE_UNGUELTIG), nichts gespeichert`,
        k4.status === 422 && k4.d.code === "KLEINGRUPPE_UNGUELTIG" && kgVon(await gespeichert(W114)) === undefined, `Status ${k4.status} ${k4.text}`);
      const k7 = await schreiben(W114, "LT", (mm) => { mm.einstellungen = { ...(mm.einstellungen || {}), kleingruppeK: 7 }; });
      pruefe(`A-6: NEU speichert Mindestgruppe 7`, k7.status === 200 && kgVon(await gespeichert(W114)) === 7, `Status ${k7.status} ${k7.text}`);
      /* W248b: zweite Restperson in einem eigenen Betrieb (der Löschlauf in `pflege` berührt sie nicht) — hier ausgeschieden mit
         früherer Nummer; ALT anonymisiert sie in Phase 3, NEU entfernt die Reste in Phase 4 allein durch Speichern. Vor der
         Sicherung angelegt, damit die Rücksicherung in ALT sie behält. */
      if (REGELN_IN_ALT) {
        const r1 = await schreiben(W114, "LT", (mm) => { mm.personen.push({ ...person("a6", "mitarbeiter", "W68-601"), ...AUSGESCHIEDEN }); });
        const r2 = await schreiben(W114, "LT", (mm) => { personVon(mm, "a6").personalnummer = "W68-602"; });
        pruefe("W248b: zweite Restperson (ausgeschieden) in NEU angelegt und umnummeriert", r1.status === 200 && r2.status === 200 && fruehere(await gespeichert(W114), "a6").length === 1,
          `Status ${r1.status}/${r2.status} ${r1.text} ${r2.text}`);
      }
      /* F13/F15: Betriebsfolge (Anker) setzen, Sicherung über das Produkt, danach Ist-Zeit und Anker ändern. */
      const a1 = await schreiben(W114, "LT", (mm) => { mm.anker = "2026-01-05"; });
      pruefe(`F15: Anker der Betriebsfolge per PUT (NEU)`, a1.status === 200, `Status ${a1.status} ${a1.text}`);
      const s = await sicherungAnlegen(W114);
      F13.marke = s.status === 200 ? s.d.marke : null;
      pruefe(`F13/F15: Sicherung über das Produkt in NEU (POST /api/sicherung)`, !!F13.marke, `Status ${s.status} ${s.text}`);
      F13.istSicherung = istVon(await gespeichert(W114), F13.tag);
      if (REGELN_IN_ALT) {
        /* Merker: eine Planzelle in der Zukunft von nach der Sicherung — verschwindet sie, wurde wirklich zurückgespielt. */
        const mk = await schreiben(W114, "PL", (mm) => { mm.abweichungen[F13.merker] = "S"; });
        pruefe("F13/F15: Merker (Planzelle) nach der Sicherung gespeichert", mk.status === 200 && (await gespeichert(W114)).abweichungen?.[F13.merker] === "S", `Status ${mk.status} ${mk.text}`);
      }
      const k = await korrektur(W114, "LT", "a1", "2026-12-03", "06:00", "13:33", "Nach der Sicherung korrigiert (synthetisch, W114)");
      const a2 = await schreiben(W114, "LT", (mm) => { mm.anker = "2026-01-06"; });
      /* ungestempelte Ist-Zeit (kein Stempel schützt sie) nach der Sicherung, durch die Planung (wie W92 F7) */
      const u = await schreiben(W114, "PL", (mm) => { mm.erfassung = { ...(mm.erfassung || {}), [F13.ohne]: OHNE_STEMPEL }; });
      pruefe(`F13: ungestempelte Ist-Zeit a2 2026-12-02 nach der Sicherung gespeichert`, u.status === 200 && istVon(await gespeichert(W114), F13.ohne) !== "null", `Status ${u.status} ${u.text}`);
      const m = await gespeichert(W114);
      F13.istJetzt = istVon(m, F13.tag); F13.stempel = stempelVon(m, F13.tag); F13.ohneJetzt = istVon(m, F13.ohne);
      pruefe(`F13/F15: nach der Sicherung Ist-Zeit a1 2026-12-03 und Anker geändert`, k.status === 200 && a2.status === 200 && F13.istJetzt !== F13.istSicherung && m.anker === "2026-01-06",
        `Status ${k.status}/${a2.status} ${k.text} ${a2.text}`);
    }
    if (REGELN_IN_ALT) {
      const a = await nummerSetzen("a2", "W68-104");
      const m = await gespeichert(W248);
      pruefe("W248: NEU führt die frühere Personalnummer eines Datensatzes aus ALT", a.status === 200 && fruehere(m, "a2").length === 1 && /68.?004/i.test(fruehere(m, "a2")[0]),
        `Status ${a.status} ${a.text} ${JSON.stringify(fruehere(m, "a2"))}`);
      if (TEILWEG) {
        await ausgeschiedeneAnlegen("a4", "W68-101", "W68-102");
        const l = await loeschlaufAusfuehren();
        const m4 = await gespeichert(W248);
        pruefe("W248: Löschlauf in NEU anonymisiert und entfernt die früheren Nummern; andere Personen behalten ihre", l.status === 200 && personVon(m4, "a4")?.anonym === true
          && !personVon(m4, "a4").personalnummer && !hatFeld(m4, "a4") && fruehere(m4, "a2").length === 1, `Status ${l.status} ${l.text}`);
        await ausgeschiedeneAnlegen("a5", "W68-201", "W68-202");   // bleibt fällig: den Löschlauf führt erst ALT aus
      } else ueberspringe("W248 Löschlauf in NEU", "ohne CENTRIC_TEILSPEICHERUNG gibt es den Löschlauf der Leitung nicht");
      await nummernSicht("W248: NEU liefert die früheren Nummern nicht an Beschäftigte, an die Planung nur mit der Personalnummer");
      listenNeu = await listen();
    }
    await phaseEnde();
    const zustandNeu = zustandVorher;
    if (F16.eintrag) {
      /* W114 F16: der Datenschutzlauf des neuen Stands bereinigt den gesperrten Altlink (Stichtag 01.02.2027, Lauf am Tag
         90 danach; Schalter nur im Werkzeugprozess, nie im Server) — Sperrnachweis feed:<sha256> ins Widerrufbuch, Eintrag
         entfernt. Danach bringt eine Host-Rücksicherung den Eintrag zurück (hier: derselbe Eintrag wieder in die Ablage). */
      const v = await mitAblage(NEU, { CENTRIC_KALENDER_UMSTELLUNG: "true",
        CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${F16.eintrag.bestand}/${F16.eintrag.mandantId}=2027-02-01` }, async (store, lib) => {
        const { altlinksBereinigen } = await lib("server/lib/kalender-altlinks.mjs");
        const vermerk = { fehler: [], kalenderAltlinksBereinigt: 0, kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0 };
        await altlinksBereinigen(store(), { heute: "2027-05-03", loeschen: true, vermerk });
        const weg = !(await store().get(`feed:${F16.hash}`, { type: "json" }));
        await store().setJSON(`feed:${F16.hash}`, F16.eintrag);
        return { bereinigt: vermerk.kalenderAltlinksBereinigt, fehler: vermerk.fehler.length, weg };
      });
      F16.buch = await buchStand();
      pruefe("F16: Altlink mit den Bibliotheken des neuen Stands bereinigt, Sperrnachweis in zustand/zugang-widerrufe.json",
        v.bereinigt === 1 && v.fehler === 0 && v.weg && !!F16.buch, JSON.stringify({ ...v, buch: !!F16.buch }));
      pruefe("F16: Host-Rücksicherung bringt den Altfeed-Eintrag zurück (synthetisch)", await feedDateiDa());
    }

    /* ======================= Phase 3: ALT (Rückweg) ====================== */
    await phaseBeginn(ALT, "Phase 3 ALT (Rückweg) auf der von NEU beschriebenen Ablage und zustand/", bildVorher, ["/mandanten/0/schichtmodellFassungen", ...NUR_ABLAGE]);
    if (REGELN_IN_ALT) pruefe("W248: Listen früherer Nummern nach dem Wechsel auf ALT unverändert gespeichert", listenNeu !== "[]" && (await listen()) === listenNeu, await listen());
    befund("zustand/ von NEU, den ALT vorfindet", Object.keys(zustandNeu).map(ohneKennung));
    if (F13.marke) {
      let m;
      if (REGELN_IN_ALT) {
        /* F15 in ALT: die Sicherung hat einen anderen Anker → 409, nichts geändert. Danach Anker zurückstellen, damit ALT die
           Sicherung von NEU wirklich zurückspielt (sonst wären die F13-Prüfungen ohne Rücksicherung leer erfüllt). */
        const vor = JSON.stringify(await gespeichert(W114));
        const w0 = await wiederherstellen(W114, F13.marke);
        pruefe("F15: ALT verweigert die Rücksicherung einer anderen Betriebsfolge (409 WIEDERHERSTELLEN_BETRIEBSFOLGE), nichts zurückgespielt",
          w0.status === 409 && w0.d.code === "WIEDERHERSTELLEN_BETRIEBSFOLGE" && JSON.stringify(await gespeichert(W114)) === vor, `Status ${w0.status} ${w0.text}`);
        const az = await schreiben(W114, "LT", (mm) => { mm.anker = "2026-01-05"; });
        pruefe("F15: Anker der Sicherung in ALT wieder gesetzt", az.status === 200 && (await gespeichert(W114)).anker === "2026-01-05", `Status ${az.status} ${az.text}`);
        const w = await wiederherstellen(W114, F13.marke);
        m = await gespeichert(W114);
        pruefe("F13/F15: ALT liest die Sicherung von NEU und spielt sie ohne Absturz zurück (kein 5xx)", w.status === 200, `Status ${w.status} ${w.text}`);
        pruefe("F13/F15: ALT hat wirklich zurückgespielt (Merker von nach der Sicherung ist weg)", w.status === 200 && !!m && m.abweichungen?.[F13.merker] === undefined, String(m?.abweichungen?.[F13.merker]));
        pruefe("F13: Rücksicherung in ALT lässt die nach der Sicherung geänderte Ist-Zeit stehen", w.status === 200 && istVon(m, F13.tag) === F13.istJetzt, istVon(m, F13.tag));
        pruefe("F13: Rücksicherung in ALT lässt die nach der Sicherung erfasste ungestempelte Ist-Zeit stehen", w.status === 200 && F13.ohneJetzt !== "null" && istVon(m, F13.ohne) === F13.ohneJetzt, istVon(m, F13.ohne));
      } else {
        /* W114 F13/F15: ALT spielt die von NEU angelegte Sicherung über das Produkt zurück (gegen die Regel „während des
           Rückwegs keine Rücksicherung“ — hier nur, um zu messen, was ALT dann tut). */
        const w = await wiederherstellen(W114, F13.marke);
        pruefe("F13/F15: ALT liest die Sicherung von NEU und spielt sie ohne Absturz zurück (kein 5xx)", w.status === 200, `Status ${w.status} ${w.text}`);
        m = await gespeichert(W114);
        risiko("F13: Rücksicherung in ALT lässt die nach der Sicherung geänderte Ist-Zeit stehen", istVon(m, F13.tag) === F13.istJetzt,
          `Ist-Zeit ${istVon(m, F13.tag) === F13.istSicherung ? "auf den Stand der Sicherung zurückgedreht" : "verändert"}`);
        risiko("F13: Rücksicherung in ALT lässt die nach der Sicherung erfasste ungestempelte Ist-Zeit stehen", istVon(m, F13.ohne) === F13.ohneJetzt,
          `ungestempelte Ist-Zeit nach der Rücksicherung ${istVon(m, F13.ohne) === "null" ? "entfernt" : "verändert"}`);
        risiko("F15: Rücksicherung in ALT verweigert eine andere Betriebsfolge (Anker)", !!m && m.anker === "2026-01-06",
          `Anker nach der Rücksicherung ${m && m.anker}`);
      }
      pruefe("F13: Stempel bleiben bei der Rücksicherung in ALT", stempelVon(m, F13.tag) === F13.stempel, stempelVon(m, F13.tag));
      pruefe("F13/F15: Rücksicherung in ALT behält die Felder des neuen Stands (Fassungen, Mindestgruppe, angelegtAm, Selbstfreigabe)",
        !!m && JSON.stringify(m.schichtmodellFassungen) === JSON.stringify(FASSUNGEN_NEU[W114]) && kgVon(m) === 7
        && !!(m.personen.find((x) => x.id === "a3") || {}).angelegtAm && selbstfreigabeDa(m) && (!REGELN_IN_ALT || selbstAnzahl(m) === 2),
        JSON.stringify({ f: !!m?.schichtmodellFassungen, kg: kgVon(m) }));
      pruefe("F13/F15: Abschlüsse und Lohnexport bleiben bei der Rücksicherung in ALT", !!(m && m.monatsabschluss["2026-11"]?.abgeschlossen === true
        && m.monatsabschluss["2026-10"]?.lohnexport && m.monatsabschluss["2026-09"]?.abgeschlossen === true));
    }
    for (const art of ARTEN) {
      const vor = betriebVon(await lesen(art));
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "LT", (m) => { m.abwesenheiten.push({ id: "abw2", personId: "a1", von: "2026-12-21", bis: "2026-12-23", art: "urlaub" }); });
      pruefe(`${art}: Rundweg-PUT mit den neuen Feldern angenommen`, p.status === 200, `Status ${p.status} ${p.text}`);
      const nach = betriebVon(await lesen(art));
      const v = verluste({ mandanten: [vor] }, { mandanten: [nach] }, ["/mandanten/0/abwesenheiten", "/mandanten/0/protokoll", "/mandanten/0/stand"]);
      pruefe(`${art}: Leseansicht nach dem PUT des alten Stands ohne Verlust`, v.length === 0, JSON.stringify(v.slice(0, 8)));
      const vA = verluste(vorAblage, await ablageBild(art), [...ERLAUBT_ABLAGE, "/kern:RAUM/mandanten/0/abwesenheiten"]);
      pruefe(`${art}: Ablage nach dem PUT des alten Stands ohne Verlust (auch Serverfelder)`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      if (TEILWEG) {
        const t = await teilSchreiben(art, "PL", "a2|2026-12-21", "S");
        pruefe(`${art}: Teilspeicherung im alten Stand`, t.status === 200, `Status ${t.status} ${t.text}`);
      }
      const fm = await schreiben(art, "LT", (mm) => { mm.schichtmodelle = (mm.schichtmodelle || []).map((x) => (x.id === MODELL_W83.id ? { ...x, tage: ["S", "F", "-"] } : x)); });
      pruefe(`${art}: Modelländerung (Tage) im alten Stand (P6 4)`, fm.status === 200, `Status ${fm.status} ${fm.text}`);
      const f3 = ((await gespeichert(art)) || {}).schichtmodellFassungen || null;
      pruefe(`${art}: Fassungen nach PUT, Teilweg und Modelländerung des alten Stands unverändert gespeichert (P6 4)`,
        JSON.stringify(f3) === JSON.stringify(FASSUNGEN_NEU[art]), JSON.stringify(f3));
      const wo10 = await abschluss(art, "wiederoeffnen", "2026-10", { grund: "Rückweg-Prüfung W68: exportierter Monat (synthetisch)" });
      pruefe(`${art}: exportierter Monat 2026-10 (Export in NEU bestätigt) lässt sich im alten Stand nicht einfach wiederöffnen`, wo10.status === 409, `Status ${wo10.status} ${wo10.text}`);
      await selbeLeitungWirdAbgewiesen(art, "2026-09");
      await exportBestaetigen(art, "2026-09", VIER_AUGEN ? "L2" : "LT");
      const gesperrt = await korrektur(art, "LT", "a1", "2026-11-18", "06:00", "14:00", "Nachtrag im abgeschlossenen Monat (synthetisch)");
      pruefe(`${art}: von NEU abgeschlossener Monat sperrt Korrekturen auch im alten Stand`, gesperrt.status >= 400 && gesperrt.status < 500, `Status ${gesperrt.status} ${gesperrt.text}`);
      const wo = await abschluss(art, "wiederoeffnen", "2026-11", { grund: "Rückweg-Prüfung W68: Monat wiedergeöffnet (synthetisch)" });
      pruefe(`${art}: Wiederöffnen 2026-11 (von NEU abgeschlossen)`, wo.status === 200, `Status ${wo.status} ${wo.text}`);
      const k = await korrektur(art, "LT", "a1", "2026-11-18", "06:00", "14:00", "Nachtrag nach Wiederöffnen (synthetisch)");
      pruefe(`${art}: Stempelkorrektur nach Wiederöffnen`, k.status === 200, `Status ${k.status} ${k.text}`);
      if (REGELN_IN_ALT) await selbstkorrekturAbgewiesen(art, "14:25", `${art}: nach dem Rückweg weist ALT die Selbstkorrektur ab (403 SELBSTKORREKTUR), nichts geändert`);
      else {
        const s3 = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", "14:15", "Eigene Zeit nach dem Rückweg (synthetisch)");
        pruefe(`${art}: nach dem Rückweg gilt die alte Regel — ALT nimmt die Selbstkorrektur wieder an`, s3.status === 200, `Status ${s3.status} ${s3.text}`);
      }
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: erneuter Monatsabschluss 2026-11 im alten Stand`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      const kd = await korrektur(art, "LT", "a1", "2026-12-01", "06:00", "14:00", "Nachtrag Dezember (synthetisch)");
      pruefe(`${art}: Stempelkorrektur Dezember`, kd.status === 200, `Status ${kd.status} ${kd.text}`);
      const m = await gespeichert(art);
      const a3 = m && m.personen.find((x) => x.id === "a3");
      pruefe(`${art}: Serverstempel angelegtAm nach dem alten Stand erhalten`, !!(a3 && a3.angelegtAm));
      pruefe(`${art}: Kennzeichen selbstfreigabe nach dem alten Stand erhalten`, selbstfreigabeDa(m) && (!REGELN_IN_ALT || selbstAnzahl(m) === 2), String(selbstAnzahl(m)));
      const k3 = (m && m.einstempeln["l1|2026-11-13"] && m.einstempeln["l1|2026-11-13"].korrekturen) || [];
      pruefe(`${art}: Korrektur der zweiten Leitung (in NEU geschrieben) nach dem alten Stand erhalten`, k3.some((x) => x && x.wer && x.wer.personId === "l2"),
        JSON.stringify(k3.map((x) => [x.wer?.personId, !!x.selbstfreigabe])));
      befund(`${art}: Verlauf 2026-11 nach ALT (Art:Selbstfreigaben)`, verlaufVon(m, "2026-11"));
    }
    /* ---- W114 in ALT: F1, F16, A-6 ---- */
    if (R.selbst && R.selbst.planer) {
      const vor = await selbstAbschluss();
      const f1 = await platzhalterAbschluss("abschliessen");
      F13.f1Alt = f1.status;
      if (REGELN_IN_ALT) pruefe("F1: ALT weist den Abschluss über den Platzhaltercode ab (403 ABSCHLUSS_PERSON_FEHLT), nichts geändert",
        f1.status === 403 && f1.d.code === "ABSCHLUSS_PERSON_FEHLT" && (await selbstAbschluss()) === vor, `Status ${f1.status} ${f1.text}`);
      else risiko("F1: ALT weist den Abschluss über den Platzhaltercode ab", f1.status !== 200, `Status ${f1.status} (alte Regel)`);
    } else ueberspringe("F1 Platzhalter-Abschluss in ALT", SELBSTSTART ? "Selbststart ohne Platzhaltercode der Planung" : "ohne CENTRIC_SELBSTSTART kein Platzhaltercode im Profil");
    if (F1O.code) {
      const vor = await ohnePersonStand();
      const f1 = await ohnePersonAbschluss("abschliessen");
      F1O.alt = f1.status;
      if (REGELN_IN_ALT) pruefe("F1 (Leitungszugang ohne Person): ALT weist den Abschluss ab (403), nichts geändert",
        ohnePersonAbgewiesen(f1) && (await ohnePersonStand()) === vor, `Status ${f1.status} ${f1.text}`);
      else risiko("F1 (Leitungszugang ohne Person): ALT weist den Abschluss ab", f1.status !== 200, `Status ${f1.status}${f1.anmeldung ? " bei der Anmeldung (E-D1)" : ""} (alte Regel)`);
    }
    if (F16.eintrag) {
      const f = await feedAbrufen();
      F16.alt = f.status;
      (REGELN_IN_ALT ? pruefe : risiko)("F16: zurückgesicherter, bereinigter Altlink bleibt in ALT gesperrt", f.status === 404, `Status ${f.status}`);
    }
    {
      const kg = (await gespeichert(W114)) || {};
      pruefe("A-6: Mindestgruppe 7 aus NEU übersteht Rücksicherung und PUTs des alten Stands", kgVon(kg) === 7, String(kgVon(kg)));
      const k3 = await schreiben(W114, "LT", (mm) => { mm.einstellungen = { ...(mm.einstellungen || {}), kleingruppeK: 3 }; });
      F13.kgAlt = kgVon(await gespeichert(W114));
      if (REGELN_IN_ALT) pruefe("A-6: ALT weist eine Mindestgruppe unter 5 ab (422 KLEINGRUPPE_UNGUELTIG), 7 bleibt",
        k3.status === 422 && k3.d.code === "KLEINGRUPPE_UNGUELTIG" && F13.kgAlt === 7, `Status ${k3.status}, gespeichert ${F13.kgAlt}`);
      else risiko("A-6: ALT weist eine Mindestgruppe unter 5 ab", !(k3.status === 200 && F13.kgAlt === 3), `Status ${k3.status}, gespeichert ${F13.kgAlt}`);
    }
    if (REGELN_IN_ALT) {
      /* W248 auf dem Rückweg. */
      const m = await gespeichert(W248);
      pruefe("W248: ALT behält die früheren Nummern nach Voll-PUT und Teilweg", fruehere(m, "a2").length === 1, JSON.stringify(fruehere(m, "a2")));
      await nummernSicht("W248: ALT liefert die früheren Nummern nicht an Beschäftigte, an die Planung nur mit der Personalnummer");
      const a = await nummerSetzen("a2", "W68-204");
      const m1 = await gespeichert(W248);
      pruefe("W248: ALT ändert die Personalnummer; die in NEU geführte Liste bleibt", a.status === 200 && personVon(m1, "a2").personalnummer === "W68-204"
        && (W248_IN_ALT ? fruehere(m, "a2").length >= 1 && fruehere(m, "a2").every((x) => fruehere(m1, "a2").includes(x))   // ALT führt die Liste selbst nach, die Einträge aus NEU bleiben
          : fruehere(m1, "a2").length === 1 && JSON.stringify(fruehere(m1, "a2")) === JSON.stringify(fruehere(m, "a2"))), `Status ${a.status} ${a.text}`);
      risiko("W248: ALT führt bei einer Änderung die bisherige Nummer nach", fruehere(m1, "a2").length === 2, `Liste ${fruehere(m1, "a2").length} Eintrag`);
      if (TEILWEG) {
        pruefe("W248: von NEU anonymisierte Person bleibt in ALT anonym und ohne frühere Nummern", personVon(m1, "a4")?.anonym === true && !hatFeld(m1, "a4"));
        const l = await loeschlaufAusfuehren();
        const m2 = await gespeichert(W248);
        pruefe("W248: Löschlauf in ALT auf den Daten von NEU läuft und anonymisiert", l.status === 200 && personVon(m2, "a5")?.anonym === true && !personVon(m2, "a5").personalnummer, `Status ${l.status} ${l.text}`);
        risiko("W248: Löschlauf in ALT entfernt auch die früheren Nummern", !hatFeld(m2, "a5"), "Liste der anonymisierten Person bleibt in ALT gespeichert, bis NEU wieder läuft");
      } else ueberspringe("W248 Löschlauf in ALT", "ohne CENTRIC_TEILSPEICHERUNG gibt es den Löschlauf der Leitung nicht");
      {
        const r = await schreiben(W114, "LT", (mm) => { Object.assign(personVon(mm, "a6") || {}, { anonym: true, personalnummer: "" }); });
        const p = personVon(await gespeichert(W114), "a6");
        pruefe("W248b: ALT anonymisiert die zweite Restperson per Speichern; die frühere Nummer bleibt dort liegen",
          r.status === 200 && p?.anonym === true && !p.personalnummer
            && (W248_IN_ALT ? !hatFeld(await gespeichert(W114), "a6") : fruehere(await gespeichert(W114), "a6").length === 1), `Status ${r.status} ${r.text}`);
      }
      /* A-6: Altwert unter 5, wie ihn ein Stand vor A-6 speichern konnte — damit Phase 4 das fail-closed-Lesen wirklich prüft. */
      await altbestandLegen(W114, async (mm) => ({ ...mm, einstellungen: { ...(mm.einstellungen || {}), kleingruppeK: 3 } }));
      pruefe("A-6: Altwert 3 in der Wegwerfablage gelegt (synthetisch)", kgVon(await gespeichert(W114)) === 3);
    }
    await phaseEnde();
    if (F16.buch) pruefe("F16: ALT lässt das Sperrbuch zugang-widerrufe.json unverändert", (await buchStand()) === F16.buch);
    {
      const weg = Object.keys(zustandNeu).filter((k) => !(k in zustandVorher));
      pruefe("ALT entfernt keine Datei, die NEU in zustand/ geschrieben hat", weg.length === 0, weg.map(ohneKennung).join(", "));
      const nurNeu = Object.keys(zustandNeu).filter((k) => /lohnfreigabe-widerruf/.test(k));
      if (nurNeu.length) pruefe("Widerrufbuch des neuen Stands (lohnfreigabe-widerruf.json) nach ALT unverändert",
        nurNeu.every((k) => zustandVorher[k] === zustandNeu[k]), nurNeu.join(", "));
    }

    /* ===================== Phase 4: NEU (wieder vorwärts) ================= */
    await phaseBeginn(NEU, "Phase 4 NEU (wieder vorwärts) nach dem Rückweg");
    for (const art of ARTEN) {
      const m = betriebVon(await lesen(art));
      pruefe(`${art}: Abschluss 2026-11 (vom alten Stand erneuert) lesbar`, !!(m && m.monatsabschluss["2026-11"] && m.monatsabschluss["2026-11"].abgeschlossen === true));
      pruefe(`${art}: Lohnexport 2026-09 (in ALT bestätigt) lesbar`, !!(m && m.monatsabschluss["2026-09"] && m.monatsabschluss["2026-09"].lohnexport));
      const mw = m && (m.schichtmodelle || []).find((x) => x.id === MODELL_W83.id);
      pruefe(`${art}: Fassung wie in Phase 2, Grundfassung der ALT-Stand (P6 4)`, !!(mw && JSON.stringify(mw.tage) === JSON.stringify(["S", "F", "-"])
        && JSON.stringify(m.schichtmodellFassungen) === JSON.stringify(FASSUNGEN_NEU[art])), JSON.stringify({ tage: mw && mw.tage, f: m && m.schichtmodellFassungen }));
      const k = await korrektur(art, "LT", "a1", "2026-12-02", "06:00", "14:00", "Nachtrag Dezember (synthetisch)");
      pruefe(`${art}: Stempelkorrektur Dezember`, k.status === 200, `Status ${k.status} ${k.text}`);
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "PL", (mm) => { mm.abweichungen["a1|2026-12-24"] = "S"; });
      pruefe(`${art}: Plan per PUT`, p.status === 200, `Status ${p.status} ${p.text}`);
      const vA = verluste(vorAblage, await ablageBild(art), ERLAUBT_ABLAGE);
      pruefe(`${art}: Ablage nach dem PUT des neuen Stands ohne Verlust`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      const wo = await abschluss(art, "wiederoeffnen", "2026-11", { grund: "Vorwärts-Prüfung W68: Monat wiedergeöffnet (synthetisch)" });
      const s4 = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", "14:20", "Eigene Zeit wieder im neuen Stand (synthetisch)");
      pruefe(`${art}: wieder im neuen Stand lehnt NEU die Selbstkorrektur ab (403 SELBSTKORREKTUR)`, s4.status === 403 && s4.d.code === "SELBSTKORREKTUR",
        `Status ${s4.status} ${s4.text}`);
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Wiederöffnen und Abschluss 2026-11 im neuen Stand`, wo.status === 200 && ab.status === 200, `Status ${wo.status}/${ab.status} ${wo.text} ${ab.text}`);
      const m4 = await gespeichert(art);
      const v4 = (m4 && m4.monatsabschluss && m4.monatsabschluss["2026-11"] && m4.monatsabschluss["2026-11"].verlauf) || [];
      /* Opus-Review W68: beide Selbstfreigaben aus ALT (Phase 1 und Phase 3) — gespeichert und im Abschluss gezählt. */
      const k4 = (m4 && m4.einstempeln["l1|2026-11-13"] && m4.einstempeln["l1|2026-11-13"].korrekturen) || [];
      pruefe(`${art}: beide Selbstfreigaben aus ALT (Phase 1 und 3) gespeichert`, k4.filter((x) => x && x.selbstfreigabe === true).length === 2,
        JSON.stringify(k4.map((x) => [x.wer?.personId, !!x.selbstfreigabe])));
      pruefe(`${art}: Selbstfreigabe-Zählung nach dem Rückweg wieder im neuen Abschluss (beide Selbstfreigaben aus ALT)`,
        v4.length > 0 && v4[v4.length - 1].selbstfreigaben >= 2, JSON.stringify(v4.map((x) => x.selbstfreigaben ?? null)));
      befund(`${art}: Verlauf 2026-11 nach NEU (Art:Selbstfreigaben)`, verlaufVon(m4, "2026-11"));
    }
    /* ---- W114 wieder in NEU: die Regeln greifen auf den Daten, die ALT geschrieben hat ---- */
    if (R.selbst && R.selbst.planer) {
      const vor = await selbstAbschluss();
      const altAbgeschlossen = F13.f1Alt === 200;
      if (altAbgeschlossen) pruefe("F1: der in ALT über den Platzhalter gesetzte Abschluss ist in NEU lesbar", vor !== "null" && (JSON.parse(vor)["2026-11"] || {}).abgeschlossen === true, vor);
      if (altAbgeschlossen) {
        /* Wiederöffnen darf die Planung ohnehin nicht (Rechteprüfung vor F1): 403, nichts geändert. */
        const wo = await platzhalterAbschluss("wiederoeffnen", { grund: "Rückweg-Prüfung W114 (synthetisch)" });
        pruefe("F1: NEU lässt den in ALT gesetzten Abschluss vom Platzhaltercode nicht wiederöffnen (403), nichts geändert",
          wo.status === 403 && (await selbstAbschluss()) === vor, `Status ${wo.status} ${wo.text}`);
      }
      const f1 = await platzhalterAbschluss("abschliessen", { monat: "2026-10" });
      pruefe("F1: NEU weist den Platzhaltercode wieder ab (403 ABSCHLUSS_PERSON_FEHLT), nichts geändert",
        f1.status === 403 && f1.d.code === "ABSCHLUSS_PERSON_FEHLT" && (await selbstAbschluss()) === vor, `Status ${f1.status} ${f1.text}`);
    } else ueberspringe("F1 Platzhalter-Abschluss wieder in NEU", SELBSTSTART ? "Selbststart ohne Platzhaltercode der Planung" : "ohne CENTRIC_SELBSTSTART kein Platzhaltercode im Profil");
    if (F1O.code) {
      const vor = await ohnePersonStand();
      if (F1O.alt === 200) befund("F1 (Leitungszugang ohne Person): in ALT gesetzter Abschluss 2026-08 in NEU", (JSON.parse(vor) || {})["2026-08"]?.abgeschlossen === true ? "lesbar, abgeschlossen" : "nicht abgeschlossen");
      const f1 = await ohnePersonAbschluss(F1O.alt === 200 ? "wiederoeffnen" : "abschliessen");
      pruefe("F1 (Leitungszugang ohne Person): NEU weist den Abschluss ab (403: keine Sitzung oder ABSCHLUSS_PERSON_FEHLT), nichts geändert — wieder vorwärts",
        ohnePersonAbgewiesen(f1) && (await ohnePersonStand()) === vor, `Status ${f1.status} ${f1.text}`);
    }
    if (F16.eintrag) {
      const f = await feedAbrufen();
      pruefe("F16: NEU sperrt den zurückgesicherten Altlink wieder (404, ohne Schalter) und entfernt den Eintrag", f.status === 404 && !(await feedDateiDa()), `Status ${f.status}`);
    }
    if (REGELN_IN_ALT) {
      /* W248b: harte Prüfung vor jedem anderen Speichern der Leitung in diesem Betrieb — kein Löschlauf, nur ein PUT. */
      const vorher = hatFeld(await gespeichert(W114), "a6");
      await frischeLeitung(W114);
      const r = await schreiben(W114, "LT", (mm) => { mm.abweichungen["a1|2026-12-23"] = "S"; });
      const m = await gespeichert(W114);
      pruefe("W248b: allein das Speichern der Leitung in NEU entfernt die in ALT liegengebliebenen früheren Nummern der zweiten Restperson",
        (W248_IN_ALT ? !vorher : vorher) && r.status === 200 && personVon(m, "a6")?.anonym === true && !personVon(m, "a6").personalnummer && !hatFeld(m, "a6"),
        `Status ${r.status}, vorher ${vorher} ${r.text}`);
    }
    {
      const m = await gespeichert(W114);
      const { kleingruppeK } = await import(pathToFileURL(path.join(NEU, "server/lib/kleingruppe.mjs")).href);
      pruefe("A-6: NEU liest den ALT-Wert der Mindestgruppe fail-closed (wirksam mindestens 5)", kleingruppeK(m) >= 5, `gespeichert ${kgVon(m)}, wirksam ${kleingruppeK(m)}`);
      befund("A-6: in ALT gespeicherte Mindestgruppe nach dem Rückweg", { gespeichert: kgVon(m), wirksam: kleingruppeK(m) });
      const k2 = await schreiben(W114, "LT", (mm) => { mm.einstellungen = { ...(mm.einstellungen || {}), kleingruppeK: 2 }; });
      pruefe("A-6: NEU weist eine neue Mindestgruppe 2 wieder ab (422 KLEINGRUPPE_UNGUELTIG)", k2.status === 422 && k2.d.code === "KLEINGRUPPE_UNGUELTIG", `Status ${k2.status} ${k2.text}`);
      const k7 = await schreiben(W114, "LT", (mm) => { mm.einstellungen = { ...(mm.einstellungen || {}), kleingruppeK: 7 }; });
      pruefe("A-6: Leitung setzt in NEU wieder einen gültigen Wert", k7.status === 200 && kgVon(await gespeichert(W114)) === 7, `Status ${k7.status} ${k7.text}`);
    }
    {
      /* F13/F15 auf den Daten, die ALT geschrieben hat: Sicherung, Ist-Zeit ändern, Rücksicherung → Ist-Zeit bleibt;
         Anker ändern, Rücksicherung → 409 WIEDERHERSTELLEN_BETRIEBSFOLGE, nichts zurückgespielt. */
      const s = await sicherungAnlegen(W114);
      const marke = s.status === 200 ? s.d.marke : null;
      pruefe("F13/F15: Sicherung über das Produkt wieder in NEU", !!marke, `Status ${s.status} ${s.text}`);
      const k = await korrektur(W114, "LT", "a1", "2026-12-03", "06:00", "13:44", "Nach der Sicherung korrigiert (synthetisch, W114)");
      const u = await schreiben(W114, "PL", (mm) => { mm.erfassung = { ...(mm.erfassung || {}), "a2|2026-12-03": { ...OHNE_STEMPEL, ende: "11:00" } }; });
      const g0 = await gespeichert(W114);
      const ist = istVon(g0, F13.tag), ohne = istVon(g0, "a2|2026-12-03");
      const w = marke ? await wiederherstellen(W114, marke) : { status: 0, text: "keine Marke", d: {} };
      const g1 = await gespeichert(W114);
      pruefe("F13: NEU lässt bei der Rücksicherung gestempelte und ungestempelte Ist-Zeiten stehen", k.status === 200 && u.status === 200 && w.status === 200
        && istVon(g1, F13.tag) === ist && ohne !== "null" && istVon(g1, "a2|2026-12-03") === ohne, `Status ${k.status}/${u.status}/${w.status} ${w.text}`);
      const a = await schreiben(W114, "LT", (mm) => { mm.anker = "2026-01-07"; });
      const vor = JSON.stringify(await gespeichert(W114));
      const w2 = marke ? await wiederherstellen(W114, marke) : { status: 0, text: "keine Marke", d: {} };
      pruefe("F15: NEU verweigert die Rücksicherung einer anderen Betriebsfolge (409 WIEDERHERSTELLEN_BETRIEBSFOLGE), nichts zurückgespielt",
        a.status === 200 && w2.status === 409 && w2.d.code === "WIEDERHERSTELLEN_BETRIEBSFOLGE" && JSON.stringify(await gespeichert(W114)) === vor,
        `Status ${a.status}/${w2.status} ${w2.text}`);
    }
    if (REGELN_IN_ALT) {
      const m = await gespeichert(W248);
      pruefe("W248: wieder in NEU ist die Liste aus Phase 2 da", (W248_IN_ALT ? fruehere(m, "a2").length >= 1 : fruehere(m, "a2").length === 1) && fruehere(m, "a2").some((x) => /68.?004/i.test(x)), JSON.stringify(fruehere(m, "a2")));
      /* W248b: Auch ein Speichern der Leitung entfernt die Reste — der Löschlauf wird deshalb vor dem ersten Speichern geprüft. */
      if (TEILWEG) {
        const vorher = hatFeld(await gespeichert(W248), "a5");
        const l = await loeschlaufAusfuehren();
        pruefe("W248: Löschlauf in NEU entfernt die in ALT liegengebliebenen früheren Nummern", (W248_IN_ALT || vorher) && l.status === 200 && !hatFeld(await gespeichert(W248), "a5"), `Status ${l.status}, vorher ${vorher} ${l.text}`);
      }
      const a = await nummerSetzen("a2", "W68-304");
      pruefe("W248: NEU führt danach die bisherige (in ALT gesetzte) Nummer nach", a.status === 200 && fruehere(await gespeichert(W248), "a2").some((x) => /68.?204/i.test(x)), `Status ${a.status} ${a.text}`);
      /* W248c: Rücksicherung in NEU auf einen Stand vor zwei Umnummerierungen — harte Prüfung. */
      await frischeLeitung(W248);
      const s = await sicherungAnlegen(W248);
      const vorSicherung = await gespeichert(W248);
      const b = await nummerSetzen("a2", "W68-404");
      const c = await nummerSetzen("a2", "W68-504");
      const w = await wiederherstellen(W248, s.d.marke);
      const nach = await gespeichert(W248);
      pruefe("W248: Sicherung, zwei Umnummerierungen und Rücksicherung in NEU laufen", s.status === 200 && b.status === 200 && c.status === 200 && w.status === 200, `Status ${s.status}/${b.status}/${c.status}/${w.status} ${w.text}`);
      pruefe("W248: Rücksicherung in NEU behält beide nach der Sicherung benutzten Personalnummern und die bisherige Liste",
        w.status === 200 && personVon(nach, "a2")?.personalnummer === personVon(vorSicherung, "a2")?.personalnummer
          && fruehere(vorSicherung, "a2").length > 0 && fruehere(vorSicherung, "a2").every((x) => fruehere(nach, "a2").includes(x))
          && [/68.?404/i, /68.?504/i].every((r) => fruehere(nach, "a2").some((x) => r.test(x))),
        `nach der Rücksicherung ${JSON.stringify(fruehere(nach, "a2"))}`);
    }
    if (REGELN_IN_ALT) listenNeu = await listen();
    await phaseEnde();

    if (REGELN_IN_ALT) {
      /* ===== Phase 4b: ALT spielt seine Produktsicherung aus Phase 1 auf den von NEU beschriebenen Daten zurück ===== */
      await phaseBeginn(ALT, "Phase 4b ALT: eigene Produktsicherung aus Phase 1 auf den Daten von NEU", bildVorher, NUR_ABLAGE);
      pruefe("W248: Listen früherer Nummern nach dem erneuten Wechsel auf ALT unverändert gespeichert", listenNeu !== "[]" && (await listen()) === listenNeu, await listen());
      const vor = await gespeichert(W248);
      const w = await wiederherstellen(W248, PRODUKTSICHERUNG.marke);
      const m = await gespeichert(W248);
      pruefe("Rücksicherung der ALT-Produktsicherung in ALT gelingt", w.status === 200, `Status ${w.status} ${w.text}`);
      pruefe("zurückgespielt: Personalnummer a2 wie in der Sicherung", personVon(m, "a2")?.personalnummer === "W68-004", String(personVon(m, "a2")?.personalnummer));
      pruefe("Liste früherer Nummern bleibt bei der Rücksicherung in ALT wie zuvor", JSON.stringify(fruehere(m, "a2")) === JSON.stringify(fruehere(vor, "a2")) && fruehere(m, "a2").length > 0, JSON.stringify(fruehere(m, "a2")));
      pruefe("Stempel und Abschlüsse bleiben bei der Rücksicherung in ALT", stempelVon(m, "a1|2026-11-10") === PRODUKTSICHERUNG.stempel
        && ["2026-09", "2026-10", "2026-11"].every((x) => m.monatsabschluss?.[x]?.abgeschlossen === true));
      const p = await schreiben(W248, "PL", (mm) => { mm.abweichungen["a1|2026-12-29"] = "S"; });
      const k = await korrektur(W248, "LT", "a1", "2026-12-02", "06:00", "14:02", "Nachtrag nach der Rücksicherung (synthetisch)");
      pruefe("Weiterarbeiten in ALT nach der Rücksicherung (Plan, Stempelkorrektur)", p.status === 200 && k.status === 200 && (await gespeichert(W248)).abweichungen["a1|2026-12-29"] === "S", `Status ${p.status}/${k.status} ${p.text} ${k.text}`);
      await phaseEnde();
    }

    /* ============ Phase 5: Sicherung von ALT unter NEU zurückgespielt ============ */
    await rm(DATEN, { recursive: true, force: true });
    await cp(SICHERUNG, DATEN, { recursive: true });
    console.log("\n  (Ablage durch die Sicherung aus Phase 1 ersetzt — Dateikopie; zustand/ von NEU bleibt)");
    await phaseBeginn(NEU, "Phase 5 NEU auf der zurückgespielten Sicherung von ALT (zustand/ von NEU)", bildSicherung);
    if (R.selbst && R.selbst.code) {
      const sa = await anmelden(R.selbst.code);
      const r = sa.status === 200 ? await http("/api/bestand", { token: sa.d.token }) : sa;
      const v = r.status === 200 && selbstSicherung ? verluste(selbstSicherung, r.d.bestand) : [{ art: "fehlt", pfad: `Status ${r.status}` }];
      pruefe("Selbststart-Betrieb nach dem Zurückspielen: Anmeldung, Lesen ohne Verlust", v.length === 0, JSON.stringify(v.slice(0, 6)));
    }
    if (F16.eintrag) {
      /* W114 F16: Die Sicherung aus Phase 1 enthält den Altfeed; das Sperrbuch in zustand/ (nie mitgesichert) bleibt. */
      const vorher = await feedDateiDa();
      const f = await feedAbrufen();
      pruefe("F16: nach dem Zurückspielen der Sicherung bleibt der bereinigte Altlink gesperrt (404) und wird entfernt",
        vorher && f.status === 404 && !(await feedDateiDa()), `Status ${f.status}, Eintrag aus der Sicherung ${vorher}`);
    }
    const an5 = await anmelden(BC);
    pruefe("Betreiber nach dem Zurückspielen angemeldet (Faktor aus der Sicherung)", an5.status === 200, `Status ${an5.status} ${an5.text}`);
    BT = an5.d.token;
    for (const art of ARTEN) {
      const m = await gespeichert(art);
      pruefe(`${art}: nach dem Zurückspielen keine Spur der Phasen 2–4 (Person a3, Abschluss 2026-11)`,
        !!(m && !m.personen.some((x) => x.id === "a3") && !(m.monatsabschluss && m.monatsabschluss["2026-11"])));
      const p = await schreiben(art, "PL", (mm) => { mm.abweichungen["a1|2026-12-28"] = "S"; });
      pruefe(`${art}: Plan per PUT nach dem Zurückspielen`, p.status === 200, `Status ${p.status} ${p.text}`);
      if (TEILWEG) {
        const t = await teilSchreiben(art, "PL", "a2|2026-12-22", "S");
        pruefe(`${art}: Teilspeicherung nach dem Zurückspielen`, t.status === 200, `Status ${t.status} ${t.text}`);
      }
      const k = await korrektur(art, "LT", "a1", "2026-11-19", "06:00", "14:00", "Nachtrag nach dem Zurückspielen (synthetisch)");
      pruefe(`${art}: Stempelkorrektur nach dem Zurückspielen`, k.status === 200, `Status ${k.status} ${k.text}`);
      await exportBestaetigen(art, "2026-10", VIER_AUGEN ? "L2" : "LT");
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Monatsabschluss 2026-11 nach dem Zurückspielen`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      const wo = await abschluss(art, "wiederoeffnen", "2026-11", { grund: "Nach dem Zurückspielen wiedergeöffnet (synthetisch)" });
      const ab2 = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Wiederöffnen und erneuter Abschluss 2026-11 nach dem Zurückspielen`, wo.status === 200 && ab2.status === 200, `Status ${wo.status}/${ab2.status}`);
    }
    /* Bestehende Kundenräume bekommen vom Betreiber keine neuen Zugänge (kundenraum_gesperrt, gewollt) — darum ein neuer Raum. */
    const r5 = await http("/api/bestand-anlegen", { methode: "POST", token: BT,
      rumpf: { neu: true, inhalt: { version: 9, stand: 1, session: null, mandanten: [betrieb("nach-ruecksicherung")] } } });
    const z5 = r5.status === 200 ? await http("/api/zugaenge", { methode: "POST", token: BT, rumpf: { bestand: r5.d.bestand,
      ...(faktoren.has(BC) ? { zweifaktor: await naechsterCode(faktoren.get(BC)) } : {}),
      eintraege: [{ rolle: "leitung", personId: "l1", name: `${MARKE} nach-ruecksicherung leitung` }] } }) : r5;
    for (const x of z5.d.zugaenge || []) merken(x.code);
    pruefe("Betreiber nach dem Zurückspielen: neuer Raum und Zugang mit frischem Code", z5.status === 200, `Status ${r5.status}/${z5.status} ${z5.text}`);
    const kz = await http("/api/zugaenge", { methode: "POST", token: BT, rumpf: { bestand: R.pflege.bestand,
      ...(faktoren.has(BC) ? { zweifaktor: await naechsterCode(faktoren.get(BC)) } : {}),
      eintraege: [{ rolle: "mitarbeiter", personId: "a2", name: `${MARKE} pflege mitarbeiter a2` }] } });
    for (const x of kz.d.zugaenge || []) merken(x.code);
    pruefe("Kundenraumschutz gilt nach dem Zurückspielen weiter (409 kundenraum_gesperrt)", kz.status === 409, `Status ${kz.status} ${kz.text}`);
    await phaseEnde();

    if (REGELN_IN_ALT) {
      /* ============ Phase 6: Rückrollen mit Rücksicherung — Dateikopie aus Phase 1, wieder ALT ============ */
      await rm(DATEN, { recursive: true, force: true });
      await cp(SICHERUNG, DATEN, { recursive: true });
      console.log("\n  (Ablage erneut durch die Sicherung aus Phase 1 ersetzt; zustand/ von NEU bleibt)");
      await phaseBeginn(ALT, "Phase 6 ALT auf der zurückgespielten Sicherung von ALT (zustand/ von NEU)", bildSicherung);
      if (F16.eintrag) { const f = await feedAbrufen(); pruefe("F16: ALT sperrt den bereinigten Altlink auch auf der Sicherung (404)", f.status === 404, `Status ${f.status}`); }
      const a6 = await anmelden(BC);
      pruefe("Betreiber in ALT nach dem Zurückspielen angemeldet", a6.status === 200, `Status ${a6.status} ${a6.text}`);
      for (const art of ARTEN) {
        const p = await schreiben(art, "PL", (mm) => { mm.abweichungen["a1|2026-12-30"] = "S"; });
        const t = TEILWEG ? await teilSchreiben(art, "PL", "a2|2026-12-23", "S") : { status: 200 };
        const k = await korrektur(art, "LT", "a1", "2026-11-19", "06:00", "14:00", "Nachtrag in ALT nach dem Zurückspielen (synthetisch)");
        pruefe(`${art}: ALT arbeitet auf der Sicherung weiter (Plan, Teilweg, Stempelkorrektur)`, p.status === 200 && t.status === 200 && k.status === 200
          && (await gespeichert(art)).abweichungen["a1|2026-12-30"] === "S", `Status ${p.status}/${t.status}/${k.status} ${p.text} ${k.text}`);
        if (VIER_AUGEN) await lohnexport(art, "lohnexport-freigeben", "2026-10", "LT");
        await exportBestaetigen(art, "2026-10", VIER_AUGEN ? "L2" : "LT");
        const ab = await abschluss(art, "abschliessen", "2026-11");
        pruefe(`${art}: Monatsabschluss 2026-11 in ALT nach dem Zurückspielen, Selbstfreigaben gezählt`, ab.status === 200
          && (await gespeichert(art)).monatsabschluss["2026-11"].verlauf.at(-1).selbstfreigaben === 2, `Status ${ab.status} ${ab.text}`);
      }
      await phaseEnde();
    }

    stand = "Gesamt";
    console.log("\nGesamt");
    pruefe("keine Antwort 5xx in allen Phasen", status5xx.length === 0, status5xx.join(" | "));
  } catch (err) {
    pruefe("Lauf ohne Abbruch", false, err && err.message ? err.message : String(err));
  } finally {
    await stoppen();
    if (BEHALTEN) console.log(`Ablage behalten: ${wurzel}`); else await rm(wurzel, { recursive: true, force: true });
  }
  const z = zusammenfassung({ profil: PROFIL, modus: MODUS, ergebnisse, risiken, uebersprungen });
  console.log(`\n${z.text}`);
  if (BERICHT) await writeFile(BERICHT, JSON.stringify({ profil: PROFIL, modus: MODUS, ergebnisse, risiken, uebersprungen, befunde, am: new Date().toISOString() }, null, 2));
  process.exit(z.exit);
}
