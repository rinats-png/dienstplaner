/* ==========================================================================
   W68 — DATENVERTRÄGLICHKEIT ZWISCHEN DEM LIVE-STAND UND DEM AUSLIEFERUNGSSTAND (Hin- und Rückweg)

   Prüft lokal und nur mit synthetischen Daten, ob der neue Stand eine vom alten Stand geschriebene Ablage liest und
   beschreibt, und ob der alte Stand (Rollback) die danach vom neuen Stand beschriebene Ablage noch verträgt.

   Ablauf (eine Wegwerfablage CENTRIC_DATEN und ein Wegwerfzustand CENTRIC_ZUSTAND, beide unter dem Temp-Verzeichnis;
   gleicher Pfeffer, gleicher Verwalterschlüssel — beide zufällig, nie ausgegeben):
     Phase 1  ALT   Betreiberzugang über /einrichten, zwei Muster-Betriebe über /api/bestand-anlegen (einer mit Paket
                    Pflege im Pilot), Zugänge Leitung/Planung/Beschäftigte, Plan per PUT, Stempelkorrekturen, Antrag und
                    Entscheidung, Monatsabschluss 2026-10.
     Phase 2  NEU   Sitzungen aus Phase 1 weiter gültig? Lesen = Stand aus Phase 1 (ohne Verlust), dann Schreiben: neue
                    Person (Serverstempel angelegtAm), Selbstkorrektur der Leitung (Kennzeichen selbstfreigabe), Antrag und
                    Entscheidung, Monatsabschluss 2026-11 (Selbstfreigabe-Hinweis).
     Phase 3  ALT   Rückweg: Lesen = Stand aus Phase 2? Rundweg-PUT wie die alte Oberfläche (GET → ändern → PUT) mit den
                    neuen Feldern; neue Felder danach noch da? Sperre des von NEU abgeschlossenen Monats wirkt? Wiederöffnen
                    und erneut abschließen des Monats 2026-11; Korrektur im Dezember.
     Phase 4  NEU   Wieder vorwärts: Lesen = Stand aus Phase 3, Monatsabschluss lesbar, Schreiben geht.
   Zusätzlich je Phasenwechsel: keine Datei der Ablage verschwindet, kein Inhalt ändert sich allein durch den Start; keine
   Antwort 5xx; Fehlerausgaben der Server gezählt.

   Aufruf:
     node werkzeug/datenvertraeglichkeit.mjs --alt <Quellbaum des Live-Stands> --neu <Quellbaum des neuen Stands>
          [--bericht datei.json] [--port 8931] [--behalten]
   Den Quellbaum des Live-Stands legt man mit `git worktree add --detach <ordner> 5a1dca7b` an (node_modules verlinken).
   Exitcode 0 nur ohne „fehlgeschlagen“. Keine Codes, Token oder Schlüssel in Ausgabe oder Bericht.
   ========================================================================== */
import { spawn } from "node:child_process";
import { mkdtemp, rm, readdir, readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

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

/* ------------------------------- Aufruf ---------------------------------- */

const istHaupt = import.meta.url === new URL(`file://${path.resolve(process.argv[1] || "")}`).href;
if (istHaupt) await hauptlauf();

async function hauptlauf() {
  const argv = process.argv.slice(2);
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const ALT = arg("--alt"), NEU = arg("--neu");
  if (!ALT || !NEU) { console.error("Aufruf: --alt <Quellbaum> --neu <Quellbaum> [--bericht datei.json] [--port N]"); process.exit(2); }
  for (const d of [ALT, NEU]) if (!(await stat(path.join(d, "server.mjs")).catch(() => null))) { console.error(`server.mjs fehlt in ${d}`); process.exit(2); }
  const PORT = Number(arg("--port") || 8931);
  const BASIS = `http://127.0.0.1:${PORT}`;
  const BERICHT = arg("--bericht");
  const BEHALTEN = argv.includes("--behalten");

  const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w68-dv-"));
  const DATEN = path.join(wurzel, "daten"), ZUSTAND = path.join(wurzel, "zustand"), STATIK = path.join(wurzel, "statik");
  for (const d of [DATEN, ZUSTAND, STATIK]) await mkdir(d, { recursive: true });
  await writeFile(path.join(STATIK, "index.html"), "<!doctype html><title>W68</title>");
  const ADMIN = "w68-verwaltung-" + randomBytes(12).toString("hex");
  const PFEFFER = "w68-pfeffer-" + randomBytes(12).toString("hex");
  const geheim = new Set([ADMIN, PFEFFER]);
  const sauber = (s) => { let t = String(s); for (const g of geheim) t = t.split(g).join("[geschwärzt]"); return t.slice(0, 400); };

  /* --------------------------- Server ---------------------------------- */
  let srv = null; let fehlerZeilen = []; let stand = "";
  function umgebung() {
    const env = {};
    for (const k of ["PATH", "HOME", "LANG", "TZ", "TMPDIR"]) if (process.env[k] !== undefined) env[k] = process.env[k];
    /* Nur diese Werte: kein Schalter aus dem Aufrufer (alle Schalter bleiben aus, wie in der Auslieferung). */
    return { ...env, PORT: String(PORT), CENTRIC_STATIK: STATIK, CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND, CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: PFEFFER, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development",
      CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus" };
  }
  async function starten(baum, name) {
    stand = name; fehlerZeilen = [];
    srv = spawn(process.execPath, ["server.mjs"], { cwd: baum, env: umgebung(), stdio: ["ignore", "ignore", "pipe"] });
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
  async function http(pfad, { methode = "GET", token = null, rumpf } = {}) {
    for (let versuch = 0; ; versuch++) {
      const a = await fetch(BASIS + pfad, { method: methode,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(rumpf !== undefined ? { "content-type": "application/json" } : {}) },
        body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
      const text = await a.text();
      if (a.status === 429 && versuch < 4) {
        const s = Math.min(120, Math.max(1, Number(a.headers.get("retry-after")) || 30));
        console.log(`  (Bremse auf ${pfad}: ${s} s warten)`);
        await new Promise((r) => setTimeout(r, s * 1000));
        continue;
      }
      if (a.status >= 500) status5xx.push(`${stand} ${methode} ${pfad} ${a.status} ${sauber(text)}`);
      let d = {}; try { d = JSON.parse(text); } catch { /* kein JSON */ }
      return { status: a.status, text: sauber(text), d: d && typeof d === "object" ? d : {} };
    }
  }

  /* ---------------------------- Ergebnis ------------------------------- */
  /** @type {{ phase: string, name: string, ok: boolean|null, detail: string }[]} */
  const ergebnisse = [];
  function pruefe(name, ok, detail = "") {
    ergebnisse.push({ phase: stand, name, ok: !!ok, detail: ok ? "" : sauber(detail) });
    console.log(`  ${ok ? "BESTANDEN     " : "FEHLGESCHLAGEN"}  ${name}${ok || !detail ? "" : ` — ${sauber(detail)}`}`);
    return !!ok;
  }
  /** Befund ohne Bewertung (Information für den Bericht). */
  const befunde = [];
  function befund(name, wert) { befunde.push({ phase: stand, name, wert }); console.log(`  BEFUND          ${name}: ${typeof wert === "string" ? wert : JSON.stringify(wert)}`); }

  /* ----------------------------- Ablage -------------------------------- */
  async function dateiStand() {
    /** @type {Record<string,string>} */
    const aus = {};
    async function lauf(d) {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) await lauf(p);
        else aus[path.relative(DATEN, p)] = createHash("sha256").update(await readFile(p)).digest("hex").slice(0, 16);
      }
    }
    await lauf(DATEN);
    return aus;
  }
  /** Gespeicherter Inhalt der Räume (Kern und Monatsscherben, ohne Standhistorie) — auch Serverfelder, die keine Rolle über
      GET /api/bestand sieht (z. B. Personenstempel angelegtAm). Schlüssel: Dateiname ohne Raumkennung. */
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
  /** Der Betrieb aus Kern und Scherben zusammengesetzt (Monatsfelder je Schlüssel zusammengeführt). */
  async function gespeichert(art) {
    const b = await ablageBild(art);
    const kern = b["kern:RAUM"];
    const m = kern && Array.isArray(kern.mandanten) ? JSON.parse(JSON.stringify(kern.mandanten[0])) : null;
    if (!m) return null;
    for (const [k, v] of Object.entries(b)) if (k.startsWith("scherbe:") && v && v.felder)
      for (const [f, w] of Object.entries(v.felder)) m[f] = { ...(m[f] || {}), ...(w || {}) };
    return m;
  }
  const ERLAUBT_ABLAGE = (art) => [/\/metadata/, `/kern:RAUM/stand`, `/kern:RAUM/mandanten/0/protokoll`, `/kern:RAUM/mandanten/0/nachrichten`];
  /** Bremsen-, Sitzungs- und Protokolldateien ändern sich bei jedem Aufruf; für „ändert sich allein durch den Start“
      zählen nur die Raum- und Kontodaten. */
  const fluechtig = (rel) => /(^|\/)(centric-takt|bremse|bremsen|sitzung|sitzungen|protokoll|spur|last|lastbremse|zaehler|takt)[^/]*(\/|$)/i.test(rel);

  /* ---------------------------- Testdaten ------------------------------ */
  const MARKE = "ZZ-W68";
  const GRUND = "Synthetischer Prüfbetrieb W68 Datenverträglichkeit – keine Buchung, keine Rechnung";
  const person = (id, rolle, nr) => ({ id, vorname: "ZZ", nachname: `W68-${id}`, rolle, personalnummer: nr,
    bereich: rolle === "mitarbeiter" ? "e1" : "ALLE", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const plan = {};
  for (let t = 1; t <= 30; t++) { const d = `2026-11-${String(t).padStart(2, "0")}`; if (t % 7 !== 0) { plan[`a1|${d}`] = "F"; plan[`l1|${d}`] = "F"; } }
  /* Gestempelte Tage (Stempelpaar mit Serverzeit) als Altbestand im angelegten Betrieb: Korrekturen brauchen einen Stempel. */
  const stempelSaat = {}, erfassungSaat = {};
  const STEMPELTAGE = [["a1", "2026-10-12"], ["a1", "2026-11-10"], ["a1", "2026-11-11"], ["a1", "2026-11-12"], ["l1", "2026-11-13"], ["a1", "2026-11-17"],
    ["a1", "2026-11-18"], ["a1", "2026-12-01"], ["a1", "2026-12-02"]];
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
    personen: [person("l1", "leitung", "W68-001"), person("p1", "planer", "W68-002"), person("a1", "mitarbeiter", "W68-003"),
      person("a2", "mitarbeiter", "W68-004")],
    abweichungen: { ...plan }, abwesenheiten: [{ id: "abw1", personId: "a2", von: "2026-11-02", bis: "2026-11-06", art: "urlaub" }],
    einstempeln: { ...stempelSaat }, erfassung: { ...erfassungSaat }, anfragen: [], nachrichten: [], protokoll: [] });

  const R = {};   // art → { bestand, T: { LT, PL, MA }, codes: {…} }
  const ARTEN = ["pflege", "basis"];
  const lesen = (art, wer = "LT") => http("/api/bestand", { token: R[art].T[wer] });
  const betriebVon = (r) => (r.d.bestand && Array.isArray(r.d.bestand.mandanten) ? r.d.bestand.mandanten[0] : null);
  async function schreiben(art, wer, aendern) {
    const r = await lesen(art, wer);
    if (r.status !== 200 || !betriebVon(r)) return { status: r.status, text: `lesen: ${r.text}`, d: {} };
    const b = JSON.parse(JSON.stringify(r.d.bestand));
    aendern(b.mandanten[0]);
    return http("/api/bestand", { methode: "PUT", token: R[art].T[wer], rumpf: { bestand: b, etag: r.d.etag, durch: MARKE } });
  }
  async function anmelden(code) { const a = await http("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } }); if (a.d.token) geheim.add(a.d.token); return a; }
  /** Sitzungen weiter gültig? Sonst neu anmelden (gezählt). */
  async function sitzungenPruefen() {
    let gueltig = 0, neu = 0;
    for (const art of ARTEN) for (const k of ["LT", "PL", "MA"]) {
      const r = await http("/api/bestand", { token: R[art].T[k] });
      if (r.status === 200) { gueltig++; continue; }
      const a = await anmelden(R[art].codes[k]);
      if (a.status === 200) { R[art].T[k] = a.d.token; neu++; }
    }
    return { gueltig, neu };
  }
  const momentaufnahme = async () => Object.fromEntries(await Promise.all(ARTEN.map(async (art) => [art, (await lesen(art)).d.bestand || null])));
  const ERLAUBT_SCHREIBEN = ["/stand", "/aktualisiert", "/geaendert", "/session"];

  const korrektur = (art, wer, personId, datum, start, ende, grund) => http("/api/stempel-korrektur", { methode: "POST", token: R[art].T[wer],
    rumpf: { personId, datum, start, ende, pause: 30, grund } });
  const abschluss = (art, aktion, monat, extra = {}) => http("/api/monatsabschluss", { methode: "POST", token: R[art].T.LT,
    rumpf: { aktion, monat, trotzPrueffaellen: true, trotzVormonat: true, ...extra } });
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

  let bildVorher = null;
  /** Phasenwechsel: Lesebild merken, Server stoppen. */
  async function phaseEnde() { bildVorher = await momentaufnahme(); await stoppen(); }
  /** Phasenbeginn: Dateien vollständig, Lesen ohne Verlust gegenüber dem Ende der vorigen Phase. */
  async function phaseBeginn(baum, name) {
    const dateienStart = await dateiStand();
    await starten(baum, name);
    console.log(`\n${name}`);
    const nachStart = await dateiStand();
    const weg = Object.keys(dateienStart).filter((k) => !(k in nachStart));
    const geaendert = Object.keys(dateienStart).filter((k) => k in nachStart && nachStart[k] !== dateienStart[k] && !fluechtig(k));
    pruefe("Start löscht keine Datei der Ablage", weg.length === 0, weg.join(", "));
    pruefe("Start allein ändert keine Raum- oder Kontodatei", geaendert.length === 0, geaendert.join(", "));
    const angelegt = Object.keys(nachStart).filter((k) => !(k in dateienStart) && !fluechtig(k));
    befund("vom Start neu angelegte Dateien", angelegt.length ? angelegt.map((k) => decodeURIComponent(k).replace(/r-[a-z0-9]{16}/g, "RAUM")) : "keine");
    const s = await sitzungenPruefen();
    befund("Sitzungen der vorigen Phase gültig", `${s.gueltig} von ${ARTEN.length * 3}${s.neu ? `, ${s.neu} neu angemeldet` : ""}`);
    const bild = await momentaufnahme();
    for (const art of ARTEN) {
      const v = verluste(bildVorher[art], bild[art]);
      pruefe(`Lesen ${art}: Stand der vorigen Phase ohne Verlust`, v.length === 0, JSON.stringify(v.slice(0, 8)));
      const neu = unterschiede(bildVorher[art], bild[art]).filter((u) => u.art === "neu");
      if (neu.length) befund(`Lesen ${art}: beim Lesen ergänzte Felder (Lazy-Upgrade)`, neu.map((u) => u.pfad).slice(0, 12));
    }
    return bild;
  }

  let code = 0;
  try {
    /* ============================ Phase 1: ALT ============================ */
    await starten(ALT, "Phase 1 ALT (Live-Stand)");
    console.log("\nPhase 1 ALT (Live-Stand)");
    const e = await http("/einrichten", { methode: "POST", rumpf: { verwaltung: ADMIN, name: `${MARKE} Betreiber`, bestand: "neu",
      rolle: "betreiber", person: null, betrieb: 0 } });
    if (e.d.zugangscode) geheim.add(e.d.zugangscode);
    if (!pruefe("Betreiberzugang über /einrichten", e.status === 200 && !!e.d.zugangscode, `Status ${e.status} ${e.text}`)) throw new Error("Abbruch");
    const an = await anmelden(e.d.zugangscode);
    const BT = an.d.token;
    if (!pruefe("Betreiber angemeldet", an.status === 200 && !!BT, `Status ${an.status} ${an.text}`)) throw new Error("Abbruch");
    for (const art of ARTEN) {
      const r = await http("/api/bestand-anlegen", { methode: "POST", token: BT,
        rumpf: { neu: true, inhalt: { version: 9, stand: 1, session: null, mandanten: [betrieb(art)] } } });
      if (!pruefe(`Muster-Betrieb ${art} über die API angelegt`, r.status === 200 && !!r.d.bestand, `Status ${r.status} ${r.text}`)) throw new Error("Abbruch");
      const z = await http("/api/zugaenge", { methode: "POST", token: BT, rumpf: { bestand: r.d.bestand, eintraege:
        [["leitung", "l1"], ["planer", "p1"], ["mitarbeiter", "a1"]].map(([rolle, personId]) => ({ rolle, personId, name: `${MARKE} ${art} ${rolle}` })) } });
      const cs = (z.d.zugaenge || []).map((x) => x.code);
      for (const c of cs) geheim.add(c);
      if (!pruefe(`Zugänge ${art}: Leitung, Planung, Beschäftigte`, z.status === 200 && cs.length === 3, `Status ${z.status} ${z.text}`)) throw new Error("Abbruch");
      R[art] = { bestand: r.d.bestand, codes: { LT: cs[0], PL: cs[1], MA: cs[2] }, T: {} };
      for (const k of ["LT", "PL", "MA"]) { const a = await anmelden(R[art].codes[k]); R[art].T[k] = a.d.token; }
      pruefe(`Anmeldung ${art}: drei Rollen`, R[art].T.LT && R[art].T.PL && R[art].T.MA);
    }
    for (const art of ARTEN) {
      const p = await schreiben(art, "PL", (m) => { for (let t = 1; t <= 18; t++) m.abweichungen[`a2|2026-12-${String(t).padStart(2, "0")}`] = "S"; });
      pruefe(`${art}: Plan Dezember per PUT (Planung)`, p.status === 200, `Status ${p.status} ${p.text}`);
      for (const [d, s, en] of [["2026-10-12", "06:00", "14:05"], ["2026-11-10", "06:01", "14:03"], ["2026-11-11", "05:58", "14:00"], ["2026-11-12", "06:00", "14:00"]]) {
        const k = await korrektur(art, "LT", "a1", d, s, en, "Nachtrag laut Dienstbuch (synthetisch)");
        pruefe(`${art}: Stempelkorrektur a1 ${d}`, k.status === 200, `Status ${k.status} ${k.text}`);
      }
      const ae = await antragUndEntscheidung(art, "2026-11-11");
      pruefe(`${art}: Korrekturantrag und Entscheidung`, ae.a.status === 200 && ae.e && ae.e.status === 200, `Antrag ${ae.a.status} ${ae.a.text} Entscheidung ${ae.e && ae.e.status} ${ae.e && ae.e.text}`);
      const ab = await abschluss(art, "abschliessen", "2026-10");
      pruefe(`${art}: Monatsabschluss 2026-10`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
    }
    await phaseEnde();

    /* ============================ Phase 2: NEU =========================== */
    await phaseBeginn(NEU, "Phase 2 NEU (Auslieferungsstand) auf der Ablage von ALT");
    for (const art of ARTEN) {
      const m0 = betriebVon(await lesen(art));
      pruefe(`${art}: Monatsabschluss 2026-10 aus ALT gelesen`, !!(m0 && m0.monatsabschluss && m0.monatsabschluss["2026-10"] && m0.monatsabschluss["2026-10"].abgeschlossen === true));
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "LT", (m) => { m.personen.push(person("a3", "mitarbeiter", "W68-005")); m.abweichungen["a3|2026-12-14"] = "F"; });
      pruefe(`${art}: neue Person per PUT`, p.status === 200, `Status ${p.status} ${p.text}`);
      const vA = verluste(vorAblage, await ablageBild(art), ERLAUBT_ABLAGE(art));
      pruefe(`${art}: Ablage nach dem ersten PUT des neuen Stands ohne Verlust`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      const neuA = unterschiede(vorAblage, await ablageBild(art)).filter((u) => u.art === "neu" && !/metadata|protokoll/.test(u.pfad)).map((u) => u.pfad);
      befund(`${art}: vom ersten PUT des neuen Stands ergänzte Felder`, neuA.slice(0, 20));
      const k1 = await korrektur(art, "LT", "l1", "2026-11-13", "06:00", "14:10", "Eigene Zeit nachgetragen (synthetisch)");
      pruefe(`${art}: Selbstkorrektur der Leitung 2026-11-13`, k1.status === 200, `Status ${k1.status} ${k1.text}`);
      const k2 = await korrektur(art, "LT", "a1", "2026-11-17", "06:00", "14:00", "Nachtrag laut Dienstbuch (synthetisch)");
      pruefe(`${art}: Stempelkorrektur a1 2026-11-17`, k2.status === 200, `Status ${k2.status} ${k2.text}`);
      const ae = await antragUndEntscheidung(art, "2026-11-12");
      pruefe(`${art}: Korrekturantrag und Entscheidung`, ae.a.status === 200 && ae.e && ae.e.status === 200, `Antrag ${ae.a.status} ${ae.a.text} Entscheidung ${ae.e && ae.e.status} ${ae.e && ae.e.text}`);
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Monatsabschluss 2026-11`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      const m = await gespeichert(art);
      const a3 = m && m.personen.find((x) => x.id === "a3");
      befund(`${art}: neue Felder nach NEU (gespeichert)`, {
        angelegtAm: !!(a3 && a3.angelegtAm),
        selbstfreigabe: !!(m && m.einstempeln["l1|2026-11-13"] && (m.einstempeln["l1|2026-11-13"].korrekturen || []).some((x) => x.selbstfreigabe === true)),
        abschluss202611: !!(m && m.monatsabschluss && m.monatsabschluss["2026-11"] && m.monatsabschluss["2026-11"].abgeschlossen === true),
        selbstfreigabenImAbschluss: ((m && m.monatsabschluss && m.monatsabschluss["2026-11"] && m.monatsabschluss["2026-11"].verlauf) || []).map((x) => x.selbstfreigaben ?? null),
      });
      pruefe(`${art}: Plan, Abwesenheit und Stempel aus ALT weiter da`, !!(m && m.abweichungen["a2|2026-12-01"] === "S" && m.abwesenheiten.some((x) => x.id === "abw1")
        && m.einstempeln["a1|2026-11-10"] && m.erfassung["a1|2026-11-10"]));
    }
    await phaseEnde();

    /* ======================= Phase 3: ALT (Rückweg) ====================== */
    await phaseBeginn(ALT, "Phase 3 ALT (Rückweg) auf der von NEU beschriebenen Ablage");
    for (const art of ARTEN) {
      const vor = betriebVon(await lesen(art));
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "LT", (m) => { m.abwesenheiten.push({ id: "abw2", personId: "a1", von: "2026-12-21", bis: "2026-12-23", art: "urlaub" }); });
      pruefe(`${art}: Rundweg-PUT mit den neuen Feldern angenommen`, p.status === 200, `Status ${p.status} ${p.text}`);
      const nach = betriebVon(await lesen(art));
      const v = verluste({ mandanten: [vor] }, { mandanten: [nach] }, ["/mandanten/0/abwesenheiten", "/mandanten/0/protokoll", ...ERLAUBT_SCHREIBEN.map((x) => "/mandanten/0" + x)]);
      pruefe(`${art}: Leseansicht nach dem PUT des alten Stands ohne Verlust`, v.length === 0, JSON.stringify(v.slice(0, 8)));
      const vA = verluste(vorAblage, await ablageBild(art), [...ERLAUBT_ABLAGE(art), "/kern:RAUM/mandanten/0/abwesenheiten"]);
      pruefe(`${art}: Ablage nach dem PUT des alten Stands ohne Verlust (auch Serverfelder)`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      const gesperrt = await korrektur(art, "LT", "a1", "2026-11-18", "06:00", "14:00", "Nachtrag im abgeschlossenen Monat (synthetisch)");
      pruefe(`${art}: von NEU abgeschlossener Monat sperrt Korrekturen auch im alten Stand`, gesperrt.status >= 400 && gesperrt.status < 500, `Status ${gesperrt.status} ${gesperrt.text}`);
      const wo = await abschluss(art, "wiederoeffnen", "2026-11", { grund: "Rückweg-Prüfung W68: Monat wiedergeöffnet (synthetisch)" });
      pruefe(`${art}: Wiederöffnen 2026-11 (von NEU abgeschlossen)`, wo.status === 200, `Status ${wo.status} ${wo.text}`);
      const k = await korrektur(art, "LT", "a1", "2026-11-18", "06:00", "14:00", "Nachtrag nach Wiederöffnen (synthetisch)");
      pruefe(`${art}: Stempelkorrektur nach Wiederöffnen`, k.status === 200, `Status ${k.status} ${k.text}`);
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: erneuter Monatsabschluss 2026-11 im alten Stand`, ab.status === 200, `Status ${ab.status} ${ab.text}`);
      const kd = await korrektur(art, "LT", "a1", "2026-12-01", "06:00", "14:00", "Nachtrag Dezember (synthetisch)");
      pruefe(`${art}: Stempelkorrektur Dezember`, kd.status === 200, `Status ${kd.status} ${kd.text}`);
      const m = await gespeichert(art);
      const a3 = m && m.personen.find((x) => x.id === "a3");
      pruefe(`${art}: Serverstempel angelegtAm nach dem alten Stand erhalten`, !!(a3 && a3.angelegtAm));
      pruefe(`${art}: Kennzeichen selbstfreigabe nach dem alten Stand erhalten`,
        !!(m && m.einstempeln["l1|2026-11-13"] && (m.einstempeln["l1|2026-11-13"].korrekturen || []).some((x) => x.selbstfreigabe === true)));
      const verlauf = m && m.monatsabschluss && m.monatsabschluss["2026-11"] && Array.isArray(m.monatsabschluss["2026-11"].verlauf) ? m.monatsabschluss["2026-11"].verlauf : [];
      befund(`${art}: Verlauf 2026-11 nach ALT (Art, Selbstfreigaben)`, verlauf.map((x) => `${x.art || x.aktion || "?"}:${x.selbstfreigaben ?? "-"}`));
    }
    await phaseEnde();

    /* ===================== Phase 4: NEU (wieder vorwärts) ================= */
    await phaseBeginn(NEU, "Phase 4 NEU (wieder vorwärts) nach dem Rückweg");
    for (const art of ARTEN) {
      const m = betriebVon(await lesen(art));
      pruefe(`${art}: Abschluss 2026-11 (vom alten Stand erneuert) lesbar`, !!(m && m.monatsabschluss["2026-11"] && m.monatsabschluss["2026-11"].abgeschlossen === true));
      const k = await korrektur(art, "LT", "a1", "2026-12-02", "06:00", "14:00", "Nachtrag Dezember (synthetisch)");
      pruefe(`${art}: Stempelkorrektur Dezember`, k.status === 200, `Status ${k.status} ${k.text}`);
      const vorAblage = await ablageBild(art);
      const p = await schreiben(art, "PL", (mm) => { mm.abweichungen["a1|2026-12-24"] = "S"; });
      pruefe(`${art}: Plan per PUT`, p.status === 200, `Status ${p.status} ${p.text}`);
      const vA = verluste(vorAblage, await ablageBild(art), ERLAUBT_ABLAGE(art));
      pruefe(`${art}: Ablage nach dem PUT des neuen Stands ohne Verlust`, vA.length === 0, JSON.stringify(vA.slice(0, 8)));
      const wo = await abschluss(art, "wiederoeffnen", "2026-11", { grund: "Vorwärts-Prüfung W68: Monat wiedergeöffnet (synthetisch)" });
      const ab = await abschluss(art, "abschliessen", "2026-11");
      pruefe(`${art}: Wiederöffnen und Abschluss 2026-11 im neuen Stand`, wo.status === 200 && ab.status === 200, `Status ${wo.status}/${ab.status} ${wo.text} ${ab.text}`);
      const m4 = await gespeichert(art);
      const v4 = (m4 && m4.monatsabschluss && m4.monatsabschluss["2026-11"] && m4.monatsabschluss["2026-11"].verlauf) || [];
      pruefe(`${art}: Selbstfreigabe-Zählung nach dem Rückweg wieder im neuen Abschluss`, v4.length > 0 && v4[v4.length - 1].selbstfreigaben >= 1,
        JSON.stringify(v4.map((x) => x.selbstfreigaben ?? null)));
      befund(`${art}: Verlauf 2026-11 nach NEU (Art, Selbstfreigaben)`, v4.map((x) => `${x.art || x.aktion || "?"}:${x.selbstfreigaben ?? "-"}`));
    }
    await phaseEnde();

    stand = "Gesamt";
    console.log("\nGesamt");
    pruefe("keine Antwort 5xx in allen Phasen", status5xx.length === 0, status5xx.join(" | "));
  } catch (err) {
    pruefe("Lauf ohne Abbruch", false, err && err.message ? err.message : String(err));
  } finally {
    await stoppen();
    if (BEHALTEN) console.log(`Ablage behalten: ${wurzel}`); else await rm(wurzel, { recursive: true, force: true });
  }
  const bestanden = ergebnisse.filter((x) => x.ok).length, fehl = ergebnisse.filter((x) => !x.ok);
  console.log(`\nErgebnis: bestanden ${bestanden} · fehlgeschlagen ${fehl.length}${fehl.length ? ` (${fehl.map((x) => `${x.phase}: ${x.name}`).join("; ")})` : ""} · übersprungen 0`);
  if (BERICHT) await writeFile(BERICHT, JSON.stringify({ ergebnisse, befunde, am: new Date().toISOString() }, null, 2));
  code = fehl.length ? 1 : 0;
  process.exit(code);
}
