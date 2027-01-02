// W240: Wechselautomatik Zusatzguthaben → API-Überbrückung (werkzeug/kontingent/api-wechsel.mjs).
// Nur Attrappen: Messdaten, Signale und Verbrauchsbuch in einem Temp-Verzeichnis, centric-api und claude als
// Shell-Attrappen, die ihre Aufrufe protokollieren. Keine echten API-Aufrufe, keine Kosten.
// zeit-ok: Uhr wird ausschließlich als fester Wert (--jetzt / z.jetzt) übergeben; keine Wanduhr im Test.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  entscheide, klassifiziereStopFailure, klassifiziereNutzung, usageReportAus, verbrauch, main, CODE, GRENZE_USD,
} from "../werkzeug/kontingent/api-wechsel.mjs";

const SKRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../werkzeug/kontingent/api-wechsel.mjs");
const T = 1_800_000_000;           // feste Uhr
const RESET = T + 10 * 3600;       // Abo-Reset in 10 h
const ERSCHOEPFT = "You've hit your monthly spend limit · raise it at https://claude.ai/settings/usage?from=cc_cli_limit_message";
const sf = (msg, error = "rate_limit") => ({ hook_event_name: "StopFailure", error, last_assistant_message: msg });
const sig = (klasse, t = T - 60, quelle = "stopfailure") => ({ t, klasse, quelle, grund: "x" });
const voll = { t: T - 120, w: 100, w_reset: RESET };
const basis = (x = {}) => ({
  jetzt: T, modus: "abo", messungen: [voll], signale: [sig("zusatz_erschoepft")], buchText: "", zyklus: { console_guthaben_usd: 80 }, zustand: {}, ...x,
});

describe("Signalklassifikation (nur dokumentierte Meldungen)", () => {
  it("monthly spend limit und ausgelaufene Usage credits gelten als Zusatzguthaben erschöpft", () => {
    expect(klassifiziereStopFailure(sf(ERSCHOEPFT)).klasse).toBe("zusatz_erschoepft");
    expect(klassifiziereStopFailure(sf("Usage credits ran out before the response was finished.", "billing_error")).klasse).toBe("zusatz_erschoepft");
  });
  it("Organisations-, Team- und Planlimit-Formen sind unklar, nicht Erschöpfung", () => {
    expect(klassifiziereStopFailure(sf("You've hit your org's monthly spend limit · visit …")).klasse).toBe("unklar");
    expect(klassifiziereStopFailure(sf("You've hit your team's shared budget · ask your admin")).klasse).toBe("unklar");
    expect(klassifiziereStopFailure(sf("You've hit your weekly limit · resets Mon 12:00am")).klasse).toBe("unklar");
  });
  it("unbekannter Fehlertyp oder fremdes Ereignis ⇒ unklar; Serverdrossel ⇒ sonstig; Console leer ⇒ api_guthaben_leer", () => {
    expect(klassifiziereStopFailure(sf(ERSCHOEPFT, "overage_neu")).klasse).toBe("unklar");
    expect(klassifiziereStopFailure({ hook_event_name: "Stop" }).klasse).toBe("unklar");
    expect(klassifiziereStopFailure(null).klasse).toBe("unklar");
    expect(klassifiziereStopFailure(sf("API Error: Server is temporarily limiting requests (not your usage limit)")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf("Credit balance is too low", "billing_error")).klasse).toBe("api_guthaben_leer");
  });
  it("Limittext nur am Anfang und nur unter rate_limit/billing_error/unknown (Opus-Review)", () => {
    expect(klassifiziereStopFailure(sf(ERSCHOEPFT, "model_not_found")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf(ERSCHOEPFT, "invalid_request")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf(ERSCHOEPFT, "unknown")).klasse).toBe("zusatz_erschoepft");
    expect(klassifiziereStopFailure(sf("API Error: " + ERSCHOEPFT)).klasse).toBe("zusatz_erschoepft");
    expect(klassifiziereStopFailure(sf("Model x not found. " + ERSCHOEPFT, "model_not_found")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf("Fehler: " + ERSCHOEPFT)).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf("Zitat: Usage credits ran out before the response was finished.", "billing_error")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf("You've hit your monthly spend limitless")).klasse).toBe("sonstig");
    expect(klassifiziereStopFailure(sf("You've hit your org's monthly spend limit · visit https://claude.ai/admin-settings/usage")).klasse).toBe("unklar");
    expect(klassifiziereStopFailure(sf("You've hit your channel's monthly spend limit · an org owner …")).klasse).toBe("unklar");
  });
  it("/usage-Bericht: am Limit ⇒ erschöpft, unter Limit ⇒ verfügbar, Lücken ⇒ unklar", () => {
    const b = (ex) => ({ rate_limits: { limits: [], extra_usage: ex } });
    expect(klassifiziereNutzung(b({ is_enabled: true, monthly_limit: 10000, used_credits: 10000, utilization: 100, currency: "USD" })).klasse).toBe("zusatz_erschoepft");
    expect(klassifiziereNutzung(b({ is_enabled: false, monthly_limit: 10000, used_credits: 10050, utilization: null })).klasse).toBe("zusatz_erschoepft");
    expect(klassifiziereNutzung(b({ is_enabled: true, monthly_limit: 10000, used_credits: 4000, utilization: 40 })).klasse).toBe("zusatz_verfuegbar");
    expect(klassifiziereNutzung(b({ is_enabled: false, monthly_limit: 10000, used_credits: 0, utilization: 0 })).klasse).toBe("unklar");
    expect(klassifiziereNutzung(b({ is_enabled: true, monthly_limit: null, used_credits: null, utilization: null })).klasse).toBe("unklar");
    expect(klassifiziereNutzung(b({ is_enabled: true, monthly_limit: 10000, used_credits: 10000, currency: "EUR" })).klasse).toBe("unklar");
    expect(klassifiziereNutzung(b(null)).klasse).toBe("unklar");
    expect(klassifiziereNutzung({ rate_limits: null }).klasse).toBe("unklar");
  });
  it("usage_report wird aus stream-json gelesen, Fremdzeilen stören nicht", () => {
    const text = ['{"type":"system","subtype":"init"}', "kein json", '{"type":"assistant","usage_report":{"rate_limits":null}}'].join("\n");
    expect(usageReportAus(text)).toEqual({ rate_limits: null });
    expect(usageReportAus("")).toBe(null);
  });
});

describe("Verbrauchsbuch", () => {
  it("summiert und bricht bei unlesbarer Zeile ab", () => {
    expect(verbrauch('{"usd":1.5}\n\n{"usd":2.25}\n')).toEqual({ ok: true, usd: 3.75 });
    expect(verbrauch('{"usd":1}\nkaputt').ok).toBe(false);
    expect(verbrauch('{"usd":-1}').ok).toBe(false);
    expect(verbrauch('{"zeit":"x"}').ok).toBe(false);
  });
  it("nur echte, endliche Zahlen ≥ 0 (Opus-Review): Zeichenkette, null, true, [] ⇒ Halt", () => {
    for (const w of ['"12"', "null", "true", "[]", '""', "{}"]) expect(verbrauch(`{"usd":${w}}`).ok, w).toBe(false);
    expect(verbrauch("null").ok).toBe(false);
    expect(verbrauch('{"usd":1e400}').ok).toBe(false);
    expect(verbrauch('{"usd":0}')).toEqual({ ok: true, usd: 0 });
    expect(entscheide(basis({ buchText: '{"usd":"95"}' })).aktion).toBe("halt");
  });
});

describe("Entscheidung im Abo-Modus (fail-closed)", () => {
  it("wechselt nur bei Abo 100 %, Reset ausstehend, frischem Erschöpfungssignal, Budget und bestätigtem Guthaben", () => {
    const e = entscheide(basis());
    expect(e.aktion).toBe("wechsel_api");
    expect(e.code).toBe(CODE.wechsel_api);
    expect(e.daten.abo_reset).toBe(RESET);
  });
  it("Abo unter 100 % ⇒ nichts", () => {
    expect(entscheide(basis({ messungen: [{ ...voll, w: 99.5 }] })).aktion).toBe("nichts");
  });
  it("ohne Messwert oder mit verstrichenem Reset ⇒ unklar", () => {
    expect(entscheide(basis({ messungen: [] })).aktion).toBe("unklar");
    expect(entscheide(basis({ messungen: [{ ...voll, w_reset: T - 1 }] })).aktion).toBe("unklar");
    expect(entscheide(basis({ messungen: [{ t: T, w: 100 }] })).aktion).toBe("unklar");
  });
  it("Abo erschöpft ohne Signal ⇒ Zusatzguthaben trägt, kein Wechsel", () => {
    expect(entscheide(basis({ signale: [] })).aktion).toBe("nichts");
  });
  it("veraltetes Signal, Signal aus der Zukunft oder aus dem Vorzyklus zählt nicht", () => {
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft", T - 3 * 3600)] })).aktion).toBe("nichts");
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft", T + 60)] })).aktion).toBe("nichts");
    const fern = { ...voll, w_reset: T + 600 };
    const vorzyklus = T + 600 - 7 * 86400 - 1;
    expect(entscheide(basis({ messungen: [fern], signale: [sig("zusatz_erschoepft", vorzyklus)], jetzt: T })).aktion).not.toBe("wechsel_api");
  });
  it("jüngeres unklares oder verfügbares Signal hebt die Erschöpfung auf", () => {
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft", T - 600), sig("unklar", T - 60)] })).aktion).toBe("unklar");
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft", T - 600), sig("zusatz_verfuegbar", T - 60, "usage")] })).aktion).toBe("nichts");
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft", T - 600), sig("sonstig", T - 60)] })).aktion).toBe("wechsel_api");
  });
  it("unlesbare Signalzeile ⇒ unklar", () => {
    expect(entscheide(basis({ signale: [sig("zusatz_erschoepft"), { kaputt: true }] })).aktion).toBe("unklar");
  });
  it("harte Budgetgrenze 100 USD: Rest unter 5 USD ⇒ Pause statt Wechsel", () => {
    const buch = `{"usd":${GRENZE_USD - 4}}\n`;
    const e = entscheide(basis({ buchText: buch }));
    expect(e.aktion).toBe("pause");
    expect(e.daten.rest).toBe(4);
    expect(entscheide(basis({ buchText: `{"usd":${GRENZE_USD + 1}}` })).aktion).toBe("pause");
  });
  it("unlesbares Buch, Fehlversuch oder unbekannter Modus ⇒ Halt bzw. unklar", () => {
    expect(entscheide(basis({ buchText: "kaputt" })).aktion).toBe("halt");
    expect(entscheide(basis({ buchFehler: "EACCES" })).aktion).toBe("halt");
    expect(entscheide(basis({ zustand: { fehlgeschlagen: { aktion: "wechsel_api" } } })).aktion).toBe("halt");
    expect(entscheide(basis({ modus: "irgendwas" })).aktion).toBe("unklar");
  });
  it("Console-Guthaben unbestätigt ⇒ unklar; ≤ Reserve ⇒ Pause", () => {
    expect(entscheide(basis({ zyklus: null })).aktion).toBe("unklar");
    expect(entscheide(basis({ zyklus: { console_guthaben_usd: 10 } })).aktion).toBe("pause");
  });
});

describe("Entscheidung im API-Modus", () => {
  const api = (x = {}) => basis({ modus: "api", zustand: { abo_reset_bei_wechsel: RESET }, ...x });
  it("vor dem Reset bleibt es bei der API", () => {
    expect(entscheide(api()).aktion).toBe("nichts");
  });
  it("Rückkehr nur mit frischem Messwert unter 100 % nach dem Reset", () => {
    const nach = RESET + 3600;
    expect(entscheide(api({ jetzt: nach, messungen: [voll, { t: nach - 60, w: 3, w_reset: RESET + 7 * 86400 }] })).aktion).toBe("rueckkehr_abo");
    expect(entscheide(api({ jetzt: nach, messungen: [voll] })).aktion).toBe("unklar");
    expect(entscheide(api({ jetzt: nach, messungen: [{ t: nach - 3600, w: 3 }] })).aktion).toBe("unklar");
    expect(entscheide(api({ jetzt: nach, messungen: [{ t: nach - 60, w: 100, w_reset: RESET + 7 * 86400 }] })).aktion).toBe("unklar");
  });
  it("Budget erschöpft oder Console leer ⇒ Pause (zurück zum Abo, keine Aufladung)", () => {
    expect(entscheide(api({ buchText: '{"usd":97}' })).aktion).toBe("pause");
    expect(entscheide(api({ signale: [sig("api_guthaben_leer")] })).aktion).toBe("pause");
  });
  it("ohne Reset-Zeitpunkt ⇒ unklar", () => {
    expect(entscheide(api({ zustand: {}, messungen: [{ t: T, w: 50 }] })).aktion).toBe("unklar");
  });
});

describe("Befehlszeile mit Attrappen", () => {
  let d, bin, log, claude;
  const datei = (n, inhalt) => writeFileSync(path.join(d, n), inhalt);
  const env = () => ({ CENTRIC_API_DIR: d, CENTRIC_API_BIN: bin, CENTRIC_CLAUDE_BIN: claude, PATH: process.env.PATH, HOME: d });
  const lauf = (argv, stdin = "") => { const z = []; const code = main(argv, { env: env(), stdin, aus: (s) => z.push(s) }); return { code, text: z.join("\n") }; };
  const aufrufe = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : []);
  const attrappe = (p, inhalt) => { writeFileSync(p, inhalt); chmodSync(p, 0o700); };

  beforeEach(() => {
    d = mkdtempSync(path.join(tmpdir(), "w240-"));
    log = path.join(d, "aufrufe.log");
    bin = path.join(d, "centric-api-attrappe");
    claude = path.join(d, "claude-attrappe");
    attrappe(bin, `#!/bin/sh\necho "$1" >> "${log}"\n[ -f "${d}/scheitern" ] && exit 1\nexit 0\n`);
    datei("kontingent.jsonl", JSON.stringify(voll) + "\n");
    datei("zyklus.json", JSON.stringify({ console_guthaben_usd: 80 }));
    datei("verbrauch.jsonl", '{"usd":1.25}\n');
  });
  afterEach(() => rmSync(d, { recursive: true, force: true }));

  it("kein Programmstart über automatische Vorgaben oder relative Pfade", () => {
    for (const wert of [undefined, "lokal"]) {
      const cfg = { ...env(), CENTRIC_API_BIN: wert, CENTRIC_CLAUDE_BIN: wert };
      for (const args of [["pruefen", "--ausfuehren"], ["nutzung", "--abfragen"]]) {
        expect(main([...args, "--jetzt", String(T)], { env: cfg, stdin: "", aus: () => {} })).toBe(CODE.halt);
      }
    }
    expect(aufrufe()).toEqual([]);
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(false);
  });

  it("Hook-Signal → Trockenlauf empfiehlt, ruft aber nichts auf; die Meldung selbst wird nicht abgelegt", () => {
    expect(lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT))).code).toBe(0);
    const abgelegt = readFileSync(path.join(d, "wechsel-signale.jsonl"), "utf8");
    expect(abgelegt).toContain("zusatz_erschoepft");
    expect(abgelegt).not.toContain("claude.ai/settings");
    const r = lauf(["pruefen", "--jetzt", String(T)]);
    expect(r.code).toBe(CODE.wechsel_api);
    expect(r.text).toContain("[Trockenlauf]");
    expect(aufrufe()).toEqual([]);
  });

  it("--ausfuehren ruft genau einmal centric-api start, merkt den Reset; zweiter Lauf wechselt nicht erneut", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]).code).toBe(CODE.wechsel_api);
    expect(aufrufe()).toEqual(["start"]);
    expect(JSON.parse(readFileSync(path.join(d, "wechsel-zustand.json"), "utf8")).abo_reset_bei_wechsel).toBe(RESET);
    datei("modus", "api\n"); // was centric-api start setzt
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T + 60)]).code).toBe(CODE.nichts);
    expect(aufrufe()).toEqual(["start"]);
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(false);
  });

  it("Rückkehr nach bestätigtem Reset ruft centric-api zurueck", () => {
    datei("modus", "api\n");
    datei("wechsel-zustand.json", JSON.stringify({ abo_reset_bei_wechsel: RESET }));
    datei("kontingent.jsonl", JSON.stringify(voll) + "\n" + JSON.stringify({ t: RESET + 300, w: 1, w_reset: RESET + 7 * 86400 }) + "\n");
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(RESET + 400)]).code).toBe(CODE.rueckkehr_abo);
    expect(aufrufe()).toEqual(["zurueck"]);
    expect(JSON.parse(readFileSync(path.join(d, "wechsel-zustand.json"), "utf8")).abo_reset_bei_wechsel).toBeUndefined();
  });

  it("Fehlschlag: keine Wiederholung, Halt bis zur Quittung", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    datei("scheitern", "");
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]).code).toBe(CODE.halt);
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T + 30)]).code).toBe(CODE.halt);
    expect(aufrufe()).toEqual(["start"]);
    expect(lauf(["quittung"]).code).toBe(CODE.bedienung);
    expect(lauf(["quittung", "Ursache", "geklärt", "--jetzt", String(T + 40)]).code).toBe(0);
    rmSync(path.join(d, "scheitern"));
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T + 50)]).code).toBe(CODE.wechsel_api);
    expect(aufrufe()).toEqual(["start", "start"]);
  });

  it("bestehende Sperre ⇒ Halt ohne Aufruf", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    datei("wechsel.sperre", "");
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]).code).toBe(CODE.halt);
    expect(aufrufe()).toEqual([]);
  });

  it("quittung entfernt keine Sperre eines laufenden Prozesses (Opus-Review)", () => {
    datei("wechsel-zustand.json", JSON.stringify({ fehlgeschlagen: { aktion: "wechsel_api" } }));
    datei("wechsel.sperre", `${process.pid} abc`);
    expect(lauf(["quittung", "Test", "--jetzt", String(T)]).code).toBe(CODE.halt);
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(true);
    expect(readFileSync(path.join(d, "wechsel-zustand.json"), "utf8")).toContain("fehlgeschlagen");
    datei("wechsel.sperre", "kaputt");
    expect(lauf(["quittung", "Test", "--jetzt", String(T)]).code).toBe(CODE.halt);
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(true);
  });

  it("quittung entfernt die Sperre eines beendeten Prozesses und meldet den Modus", () => {
    const tot = spawnSync(process.execPath, ["-e", ""]).pid;
    datei("wechsel.sperre", `${tot} abc`);
    datei("modus", "api\n");
    const r = lauf(["quittung", "Abbruch", "geprüft", "--jetzt", String(T)]);
    expect(r.code).toBe(0);
    expect(r.text).toContain("Modus: api");
    expect(r.text).toContain("API-Überbrückung ist aktiv");
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(false);
  });

  it("quittung bei unbekanntem Modus ⇒ Halt, nichts geändert", () => {
    datei("wechsel-zustand.json", JSON.stringify({ fehlgeschlagen: { aktion: "wechsel_api" } }));
    datei("modus", "kaputt\n");
    expect(lauf(["quittung", "Test", "--jetzt", String(T)]).code).toBe(CODE.halt);
    expect(readFileSync(path.join(d, "wechsel-zustand.json"), "utf8")).toContain("fehlgeschlagen");
  });

  it("finally löscht nur die eigene Sperre: eine während des Laufs ersetzte Sperre bleibt", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    // Attrappe ersetzt die Sperre während des Laufs durch eine fremde.
    attrappe(bin, `#!/bin/sh\necho "$1" >> "${log}"\necho "999999 fremd" > "${d}/wechsel.sperre"\nexit 0\n`);
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]).code).toBe(CODE.wechsel_api);
    expect(readFileSync(path.join(d, "wechsel.sperre"), "utf8").trim()).toBe("999999 fremd");
  });

  it("während des Laufs trägt die Sperre die eigene PID", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    attrappe(bin, `#!/bin/sh\ncat "${d}/wechsel.sperre" >> "${log}"\nexit 0\n`);
    lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]);
    expect(aufrufe()[0]).toMatch(new RegExp(`^${process.pid} [0-9a-f]{16}$`));
    expect(existsSync(path.join(d, "wechsel.sperre"))).toBe(false);
  });

  it("Pause im Abo-Modus ruft nichts auf", () => {
    lauf(["signal", "--jetzt", String(T - 60)], JSON.stringify(sf(ERSCHOEPFT)));
    datei("verbrauch.jsonl", '{"usd":99}\n');
    expect(lauf(["pruefen", "--ausfuehren", "--jetzt", String(T)]).code).toBe(CODE.pause);
    expect(aufrufe()).toEqual([]);
  });

  it("nutzung --abfragen: ein Lauf der claude-Attrappe, Bericht wird klassifiziert", () => {
    const zeile = JSON.stringify({ type: "assistant", usage_report: { rate_limits: { limits: [], extra_usage: { is_enabled: true, monthly_limit: 10000, used_credits: 10000, utilization: 100, currency: "USD" } } } });
    attrappe(claude, `#!/bin/sh\necho "$*" >> "${log}"\necho '{"type":"system","subtype":"init"}'\necho '${zeile}'\n`);
    const r = lauf(["nutzung", "--abfragen", "--jetzt", String(T - 30)]);
    expect(r.code).toBe(0);
    expect(r.text).toContain("zusatz_erschoepft");
    expect(aufrufe()).toEqual(["-p /usage --output-format stream-json --verbose"]);
    expect(lauf(["pruefen", "--jetzt", String(T)]).code).toBe(CODE.wechsel_api);
  });

  it("nutzung: scheiternder claude-Lauf ⇒ unklar, und das sperrt den Wechsel", () => {
    attrappe(claude, "#!/bin/sh\nexit 3\n");
    lauf(["signal", "--jetzt", String(T - 600)], JSON.stringify(sf(ERSCHOEPFT)));
    expect(lauf(["nutzung", "--abfragen", "--jetzt", String(T - 30)]).code).toBe(CODE.unklar);
    expect(lauf(["pruefen", "--jetzt", String(T)]).code).toBe(CODE.unklar);
  });

  it("als Prozess: Exitcode und stdin-Signal", () => {
    const e = { ...env() };
    const s = spawnSync(process.execPath, [SKRIPT, "signal", "--jetzt", String(T - 60)], { input: JSON.stringify(sf(ERSCHOEPFT)), env: e, encoding: "utf8" });
    expect(s.status).toBe(0);
    const p = spawnSync(process.execPath, [SKRIPT, "pruefen", "--jetzt", String(T)], { env: e, encoding: "utf8" });
    expect(p.status).toBe(CODE.wechsel_api);
    expect(spawnSync(process.execPath, [SKRIPT, "unsinn"], { env: e }).status).toBe(CODE.bedienung);
  });

  it("quittung schreibt wechsel-zustand.json atomar mit Modus 0600 ohne .tmp-Reste", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    datei("wechsel-zustand.json", JSON.stringify({ fehlgeschlagen: { aktion: "wechsel_api", t: T - 10 } }));
    const r = lauf(["quittung", "geprueft", "--jetzt", String(T)]);
    expect(r.code).toBe(0);
    const zstPfad = path.join(d, "wechsel-zustand.json");
    expect(JSON.parse(readFileSync(zstPfad, "utf8"))).toEqual({});
    expect(statSync(zstPfad).mode & 0o777).toBe(0o600);
    expect(readdirSync(d).filter((f) => f.includes(".tmp"))).toEqual([]);
  });
});
