/* E1 (WP-19, Browser-E2E der Branchenmodule): isolierte synthetische Testumgebung der zwölf Branchenmodule.

   Warum ein eigener Server: In der Registry (server/lib/branchenmodule.mjs) stehen alle zwölf Module auf „geplant“; ein Prüfmodus in der
   Produktion wird nicht gebaut (docs/acc45/WP-19-MODULABNAHME.md Abschn. 1). Ohne wirksamen Status ist im Browser nur die Verwaltungsansicht
   zu sehen. Damit die Bedienwege (Einschalten mit Reihenfolge und Mitbestimmung, Moduloberflächen, Ausschalten, Ausnahmeweg) vor der
   Statusentscheidung des Betreibers im Browser geprüft werden können, hebt NUR dieser Wegwerf-Testserver die Module auf „vorlaeufig“
   (e2e/module-freigabe.mjs). Der reguläre Testserver und alle anderen Specs sehen die echte Registry.

   Gestartet aus e2e/global-setup.mjs als VIERTER Testserver neben dem regulären, dem Planer- und dem Teilweg-Testserver (nicht gegen
   einen fremden Container):
   1. Testbau der Oberfläche (e2e/module-vite.config.mjs) in einen Wegwerfordner.
   2. Seed (e2e/module-seed.mjs, Kindprozess): Markerdatei, je Projekt ein eigener Raum, Zugänge je Rolle.
   3. Server: node --import e2e/uhr-vorlauf.mjs --import e2e/module-testfreigabe.mjs server.mjs (eigener Port, E2E_MODULE_PORT, Vorgabe
      Port des Testservers + 3 — PORT + 1 Planer, PORT + 2 Teilweg; eigener Wegwerf-Datenordner; nur synthetische Daten).
   Die Zugangscodes gehen nur über MODULE_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. Keine externen Dienste. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PORT } from "./umgebung.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX, MARKER_VAR, MARKER_WERT } from "./module-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MODULE_PORT = Number(process.env.E2E_MODULE_PORT || PORT + 3);
export const MODULE_BASIS = `http://127.0.0.1:${MODULE_PORT}`;
/** Umgebungsvariable mit { basis, raeume: { <Projekt>: { raum, codes } }, rest: { … }, abnahme: { … } } für die Testprozesse (nie
    ausgegeben). `raeume`: e2e/branchenmodule-ablauf.spec.mjs; `rest`: e2e/branchenmodule-rest.spec.mjs; `abnahme`:
    e2e/wp19-abnahme-anlagen-konti.spec.mjs; `abnahmePflege`: e2e/wp19-abnahme-pflege.spec.mjs; `eigenerBereich`: e2e/bp1-eigener-bereich.spec.mjs;
    `abnahmeGeteilt`: e2e/wp19-abnahme-geteilter-dienst.spec.mjs; `abnahmeFunktion`: e2e/wp19-abnahme-funktionsdienst.spec.mjs; `abnahmePosten`:
    e2e/wp19-abnahme-posten.spec.mjs; `abnahmeRotation`: e2e/wp19-abnahme-rotation.spec.mjs; `nutzer`: e2e/modul-nutzerablaeufe.spec.mjs (je eigene Räume, kein gemeinsamer Zustand). */
export const MODULE_UMGEBUNG_VAR = "CENTRIC_E2E_MODULE";
/** Die Projekte, in denen e2e/branchenmodule-ablauf.spec.mjs läuft: Tablet quer (1024x768) und Telefon (390x844). */
export const MODULE_PROJEKTE = Object.freeze(["1024x768", "390x844"]);
/** Die Projekte der Abnahme WP-19.13 (e2e/wp19-abnahme-anlagen-konti.spec.mjs): Telefon 360 und 390, Tablet hoch und quer. */
export const ABNAHME_PROJEKTE = Object.freeze(["360x740", "390x844", "768x1024", "1024x768"]);
/** Die Projekte der Abnahme Pflege (e2e/wp19-abnahme-pflege.spec.mjs): dieselben vier Größen, eigene Räume „abnahme-pflege“. */
export const ABNAHME_PFLEGE_PROJEKTE = ABNAHME_PROJEKTE;
/** Die Projekte der Abnahme Geteilter Dienst (e2e/wp19-abnahme-geteilter-dienst.spec.mjs): dieselben vier Größen, eigene Räume „abnahme-geteilt“. */
export const ABNAHME_GETEILT_PROJEKTE = ABNAHME_PROJEKTE;
/** Die Projekte der Abnahme Funktionsdienst (e2e/wp19-abnahme-funktionsdienst.spec.mjs, FD-8): dieselben vier Größen, eigene Räume „abnahme-funktion“. */
export const ABNAHME_FUNKTION_PROJEKTE = ABNAHME_PROJEKTE;
/** Die Projekte der Abnahme Posten (e2e/wp19-abnahme-posten.spec.mjs, PO-8): dieselben vier Größen, eigene Räume „abnahme-posten“. */
export const ABNAHME_POSTEN_PROJEKTE = ABNAHME_PROJEKTE;
/** Die Projekte der Abnahme Rotation (e2e/wp19-abnahme-rotation.spec.mjs, RO-8): dieselben vier Größen, eigene Räume „abnahme-rotation“. */
export const ABNAHME_ROTATION_PROJEKTE = ABNAHME_PROJEKTE;
/** Die Projekte der Prüfung „eigener Bereich“ (e2e/bp1-eigener-bereich.spec.mjs, BP-B1): Telefon 390 und Tablet quer; eigene Räume, die wie die Räume der
    Abnahme Pflege geseedet werden (Präfix „abnahme-pflege“: vier Personen im Dienst mit Qualifikationen, Beschäftigte, Schichtverantwortung). */
export const EIGENER_BEREICH_PROJEKTE = Object.freeze(["390x844", "1024x768"]);
/** Die Breiten der Bedienprüfung (e2e/modul-bedienung.spec.mjs): Telefon 390 und Schreibtisch 1280; je Breite ein eigener Raum, geseedet wie „eigener Bereich“. */
export const BEDIEN_BREITEN = Object.freeze(["390x844", "1280x800"]);
/** Der Raum der Nutzerabläufe je Rolle (e2e/modul-nutzerablaeufe.spec.mjs): ein Raum „abnahme-pflege-bereich-nutzer“ (geseedet wie „eigener Bereich“: Pflegeabnahme, Beschäftigte, Schichtverantwortung); die Größen je Rolle setzt die Spec. */
export const NUTZER_LAEUFE = Object.freeze(["lauf"]);
/** Raumname je Projekt. */
export const moduleRaum = (projekt, teil = "") => `e2e-module-${teil ? `${teil}-` : ""}${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. Staging-Gate mit fremdem Container). */
export function moduleUmgebung(env = process.env) {
  try { const u = JSON.parse(env[MODULE_UMGEBUNG_VAR] || "null"); return u && typeof u === "object" && u.basis && u.raeume ? u : null; } catch { return null; }
}

/** Umgebung des Testservers: nur die genannten Werte; nichts aus dem Aufrufer, das einen Schalter öffnen könnte (Demo, Selbststart …). */
export function moduleServerUmgebung({ daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(MODULE_PORT), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    /* Abnahme WP-19.12: „Übernehmen“ des Kontischicht-Assistenten braucht die Pflege der Schichtmodelle (Vorgabe AUS, server/lib/schalter.mjs). */
    CENTRIC_SCHICHTMODELL_PFLEGE: "true",
    [UHR_VERSATZ_VAR]: String(versatz), [MARKER_VAR]: MARKER_WERT };
}

/** Startargumente des Testservers: Uhr-Vorlauf der Suite, Test-Einstieg der Module, dann der unveränderte Produktions-Einstieg server.mjs. */
export const moduleServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href,
  "--import", pathToFileURL(path.join(WURZEL, "e2e", "module-testfreigabe.mjs")).href, "server.mjs"];

/**
 * Baut, seedet und startet die Testumgebung. Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[MODULE_UMGEBUNG_VAR].
 * @param {{ versatz: number, weg: string[], projekte?: readonly string[] }} o  weg: Liste der Wegwerfordner (räumt der Aufrufer ab)
 */
export async function moduleTestumgebungStarten({ versatz, weg, projekte = MODULE_PROJEKTE }) {
  const dist = await mkdtemp(path.join(tmpdir(), "centric-e2e-modulbau-")); weg.push(dist);
  execFileSync(process.execPath, [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--config", path.join(WURZEL, "e2e", "module-vite.config.mjs"),
    "--outDir", dist, "--emptyOutDir"], { cwd: WURZEL, stdio: "ignore" });
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const admin = "e2e-module-admin-" + zufall();
  const pfeffer = "e2e-module-pfeffer-" + zufall();
  const raeume = Object.fromEntries(projekte.map((p) => [p, moduleRaum(p)]));
  const restRaeume = Object.fromEntries(projekte.map((p) => [p, moduleRaum(p, "rest")]));
  const abnahmeRaeume = Object.fromEntries(ABNAHME_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme")]));
  const pflegeRaeume = Object.fromEntries(ABNAHME_PFLEGE_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-pflege")]));
  const geteiltRaeume = Object.fromEntries(ABNAHME_GETEILT_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-geteilt")]));
  const funktionRaeume = Object.fromEntries(ABNAHME_FUNKTION_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-funktion")]));
  const postenRaeume = Object.fromEntries(ABNAHME_POSTEN_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-posten")]));
  const rotationRaeume = Object.fromEntries(ABNAHME_ROTATION_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-rotation")]));
  const bereichRaeume = Object.fromEntries(EIGENER_BEREICH_PROJEKTE.map((p) => [p, moduleRaum(p, "abnahme-pflege-bereich")]));
  const bedienRaeume = Object.fromEntries(BEDIEN_BREITEN.map((p) => [p, moduleRaum(p, "abnahme-pflege-bereich-bedienung")]));
  const nutzerRaeume = Object.fromEntries(NUTZER_LAEUFE.map((p) => [p, moduleRaum(p, "abnahme-pflege-bereich-nutzer")]));
  /* Eigener Raum der Bedienbarkeitsmessung (e2e/bedienbarkeit-messung.spec.mjs): sie schaltet Module ein; im Raum der Bedienprüfung käme ihr Lauf der Prüfung zuvor. */
  const messRaeume = Object.fromEntries(BEDIEN_BREITEN.map((p) => [p, moduleRaum(p, "abnahme-pflege-bereich-messung")]));
  const umg = moduleServerUmgebung({ daten, dist, admin, pfeffer, versatz });
  const seedEnv = { ...umg };
  delete seedEnv[MARKER_VAR];
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-modulcodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "module-seed.mjs"), codedatei, ...Object.values(raeume), ...Object.values(restRaeume), ...Object.values(abnahmeRaeume), ...Object.values(pflegeRaeume), ...Object.values(geteiltRaeume), ...Object.values(funktionRaeume), ...Object.values(postenRaeume), ...Object.values(rotationRaeume), ...Object.values(bedienRaeume), ...Object.values(nutzerRaeume), ...Object.values(messRaeume), ...Object.values(bereichRaeume)], { cwd: WURZEL, env: seedEnv, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"));
  const srv = spawn(process.execPath, moduleServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"], env: umg });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  try {
    let da = false;
    for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
      try { da = (await fetch(MODULE_BASIS + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Testserver der Module startet nicht" + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
    const je = (rs) => Object.fromEntries(Object.entries(rs).map(([p, r]) => [p, { raum: r, codes: codes[r] }]));
    const umgebung = { basis: MODULE_BASIS, raeume: je(raeume), rest: je(restRaeume), abnahme: je(abnahmeRaeume), abnahmePflege: je(pflegeRaeume), abnahmeGeteilt: je(geteiltRaeume), eigenerBereich: je(bereichRaeume),
      abnahmeFunktion: je(funktionRaeume), abnahmePosten: je(postenRaeume), abnahmeRotation: je(rotationRaeume), bedienung: je(bedienRaeume), nutzer: je(nutzerRaeume), messung: je(messRaeume) };
    process.env[MODULE_UMGEBUNG_VAR] = JSON.stringify(umgebung);
    return { umgebung, aufraeumen };
  } catch (x) {
    aufraeumen();
    throw x;
  }
}
