#!/usr/bin/env node
/* ==========================================================================
   DEMO-ALTBESTAND KORRIGIEREN — gezielte, idempotente Einmal-Korrektur für
   persistierte Demo-Altbestände in `demo-schau` und `demo-klinik`

   Vorbild: werkzeug/demo-pausen-korrigieren.mjs.
   Zweck:
   - a) `demo-schau` (`branche === "produktion"`, `Steinbach Fertigung GmbH`):
        Qualifikation `q2` (`Staplerschein`) NUR wenn `ebene === "bund"` UND
        `grundlage === "§ 34a Abs. 1a GewO"` auf `ebene: "betrieb"`,
        `bezug: "taetigkeit"`, `grundlage: "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich"`.
   - b) `demo-klinik` (`id === "m-demo-klinik"`):
        Eintrag `pk-pf-03|2026-12-26` NUR wenn `abweichungen[key] === "N"` UND
        `bereitschaft[key].stufe === "st-rb-1"` UND `beginn === "20:00"` auf
        `abweichung: "S"` und `beginn: "22:00"` (`zyklus.wochen` und alle
        übrigen Felder bleiben unverändert).

   Harte Schutzbedingungen (fail-closed):
   - Explizite Raum-Allowlist: ausschließlich `demo-schau` und `demo-klinik`.
   - Nur Sitzungen mit `demo === true` und `schreiben === "voll"`.
   - Jeder Nicht-Demo-Mandant bricht den Lauf vor jedem Schreibvorgang ab.
   - Vorgabe ist Trockenlauf (`--dry-run`); Schreiben erfordert `--ausfuehren`.
   - Vor jedem `PUT /api/bestand`: lokale Sicherungskopie (Ordner 700, Datei 600,
     `flag: "wx"`, nie überschreiben). Schlägt sie fehl, wird nichts geschrieben.
   - Nach jedem `PUT /api/bestand`: erneutes `GET /api/bestand` prüft `nochOffen === 0`.
   - Bei HTTP `429`: sofort fail-closed abbrechen (0 Wiederholungen).
   - Bei HTTP `409`: maximal 1 frischer Neuversuch mit neuem `GET /api/bestand`.
   - Zugangscodes, Sitzungsmarken und Antwortrümpfe werden nie ausgegeben.

   Aufruf:
     node werkzeug/demo-altbestand-korrigieren.mjs --basis https://app.centric-dienstplanung.de [--raum demo-schau|demo-klinik] [--dry-run]
     node werkzeug/demo-altbestand-korrigieren.mjs --basis https://app.centric-dienstplanung.de [--raum demo-schau|demo-klinik] --ausfuehren
     … --code-datei <Datei (chmod 600)> | --code-eingabe
     … --sicherung <Ordner> (Vorgabe ~/.local/share/centric-demo-sicherung)

   Ausgang: 0 = erledigt / nichts zu tun (auch Trockenlauf), 1 = Fehler, 2 = Aufruffehler.
   ========================================================================== */
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ERLAUBTE_RAEUME = Object.freeze(["demo-schau", "demo-klinik"]);
export const DEMO_SCHAU_KONTAKTE = Object.freeze(new Set([
  "leitung@nordwacht.de",
  "leitung@lindenhof.de",
  "personal@steinbach.de",
]));
export const DEMO_SCHAU_BETRIEBE = Object.freeze([
  Object.freeze({ name: "Nordwacht Sicherheitsdienste GmbH", branche: "sicherheit" }),
  Object.freeze({ name: "Seniorenzentrum Lindenhof", branche: "pflege" }),
  Object.freeze({ name: "Steinbach Fertigung GmbH", branche: "produktion" }),
]);
export const DEMO_KLINIK_ID = "m-demo-klinik";
export const DEMO_KLINIK_SCHLUESSEL = "pk-pf-03|2026-12-26";
export const DEMO_KLINIK_NACHTRAG_GRUND = "Demo-Altbestand korrigiert: Rufbereitschaftsbeginn 22:00 an Spätdienst S angeglichen";
export const DEMO_KLINIK_BESTAETIGUNG_ID = "bp-demo-altbestand-pk-pf-03-2026-12-26";
export const STAPLERSCHEIN_ALT_GRUNDLAGE = "§ 34a Abs. 1a GewO";
export const STAPLERSCHEIN_NEU_GRUNDLAGE = "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich";

const ZEITLIMIT = 30000;

export class Aufruffehler extends Error {}

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Prüft streng, ob ein Mandant zu den bekannten synthetischen Demo-Mandanten des Raums gehört. */
export function istErlaubterDemoMandant(raum, mandant) {
  if (!ERLAUBTE_RAEUME.includes(raum) || !istObjekt(mandant)) return false;
  if (mandant.demo === false || mandant.istDemo === false) return false;
  if (raum === "demo-klinik") return mandant.id === DEMO_KLINIK_ID;
  if (mandant.id === DEMO_KLINIK_ID) return false;
  if (mandant.kontakt !== undefined && mandant.kontakt !== null && typeof mandant.kontakt !== "string") return false;
  if (typeof mandant.kontakt === "string" && mandant.kontakt.trim().length > 0) {
    return DEMO_SCHAU_KONTAKTE.has(mandant.kontakt.trim().toLowerCase());
  }
  return typeof mandant.name === "string"
    && typeof mandant.branche === "string"
    && DEMO_SCHAU_BETRIEBE.some((b) => b.name === mandant.name.trim() && b.branche === mandant.branche.trim());
}

/**
 * Berechnet den exakten, vorbedingungsgebundenen Reparaturplan für einen Mandanten.
 * @param {string} raum
 * @param {any} mandant
 * @returns {{ typ: string, id: string, feld: string, alt: any, neu: any, qualIndex?: number }[]}
 */
export function mandantAltbestandPlan(raum, mandant) {
  const aenderungen = [];
  if (!istErlaubterDemoMandant(raum, mandant)) return aenderungen;

  if (raum === "demo-schau" && mandant.branche === "produktion" && Array.isArray(mandant.qualifikationen)) {
    mandant.qualifikationen.forEach((q, idx) => {
      if (!istObjekt(q)) return;
      if (q.id !== "q2" || q.name !== "Staplerschein") return;
      if (q.ebene === "bund" && q.grundlage === STAPLERSCHEIN_ALT_GRUNDLAGE) {
        aenderungen.push({
          typ: "staplerschein",
          id: "q2",
          qualIndex: idx,
          feld: "qualifikationen[q2]",
          alt: { ebene: q.ebene, bezug: q.bezug, grundlage: q.grundlage },
          neu: { ebene: "betrieb", bezug: "taetigkeit", grundlage: STAPLERSCHEIN_NEU_GRUNDLAGE },
        });
      }
    });
  }

  if (raum === "demo-klinik" && mandant.id === DEMO_KLINIK_ID) {
    const abw = istObjekt(mandant.abweichungen) ? mandant.abweichungen : null;
    const ber = istObjekt(mandant.bereitschaft) ? mandant.bereitschaft : null;
    const rb = ber && istObjekt(ber[DEMO_KLINIK_SCHLUESSEL]) ? ber[DEMO_KLINIK_SCHLUESSEL] : null;
    if (abw && abw[DEMO_KLINIK_SCHLUESSEL] === "N" && rb && rb.stufe === "st-rb-1" && rb.beginn === "20:00") {
      aenderungen.push({
        typ: "demo-klinik-pk-pf-03",
        id: DEMO_KLINIK_SCHLUESSEL,
        feld: `abweichungen+bereitschaft[${DEMO_KLINIK_SCHLUESSEL}]`,
        alt: { abweichung: abw[DEMO_KLINIK_SCHLUESSEL], beginn: rb.beginn },
        neu: { abweichung: "S", beginn: "22:00" },
      });
    }
  }

  return aenderungen;
}

/**
 * Erstellt den vollständigen Plan für alle Mandanten eines erlaubten Demoraums.
 * Lehnt jeden Nicht-Demo-Mandanten fail-closed ab (`ok: false`).
 * @param {string} raum
 * @param {any[]} mandanten
 */
export function bestandAltbestandPlan(raum, mandanten) {
  if (!ERLAUBTE_RAEUME.includes(raum)) {
    return { ok: false, fehler: `Raum „${String(raum)}“ ist nicht in der Demo-Allowlist.`, plaene: [], gesamt: 0 };
  }
  if (!Array.isArray(mandanten)) {
    return { ok: false, fehler: "Bestand enthält keine Mandantenliste.", plaene: [], gesamt: 0 };
  }
  const plaene = [];
  let gesamt = 0;
  for (const m of mandanten) {
    if (!istErlaubterDemoMandant(raum, m)) {
      const label = istObjekt(m) && m.id ? String(m.id).slice(0, 40) : "unbekannt";
      return {
        ok: false,
        fehler: `Nicht-Demo- oder Fremdmandant (${label}) im Raum ${raum} abgelehnt (fail-closed).`,
        plaene: [],
        gesamt: 0,
      };
    }
    const aenderungen = mandantAltbestandPlan(raum, m);
    plaene.push({ mandant: m, aenderungen });
    gesamt += aenderungen.length;
  }
  return { ok: true, plaene, gesamt };
}

/** Wendet den Plan auf eine tiefe Kopie eines Mandanten an; alle anderen Felder bleiben unverändert. */
export function planAnwenden(mandant, aenderungen) {
  const kopie = JSON.parse(JSON.stringify(mandant));
  for (const a of aenderungen) {
    if (a.typ === "staplerschein" && Number.isInteger(a.qualIndex) && istObjekt(kopie.qualifikationen[a.qualIndex])) {
      kopie.qualifikationen[a.qualIndex].ebene = a.neu.ebene;
      kopie.qualifikationen[a.qualIndex].bezug = a.neu.bezug;
      kopie.qualifikationen[a.qualIndex].grundlage = a.neu.grundlage;
    } else if (a.typ === "demo-klinik-pk-pf-03") {
      kopie.abweichungen[DEMO_KLINIK_SCHLUESSEL] = a.neu.abweichung;
      kopie.bereitschaft[DEMO_KLINIK_SCHLUESSEL].beginn = a.neu.beginn;
      const best = Array.isArray(kopie.bestaetigungen) ? kopie.bestaetigungen : [];
      if (!best.some((e) => istObjekt(e) && e.id === DEMO_KLINIK_BESTAETIGUNG_ID)) {
        kopie.bestaetigungen = [
          ...best,
          {
            id: DEMO_KLINIK_BESTAETIGUNG_ID,
            personId: "pk-pf-03",
            datum: "2026-12-26",
            dienstId: "N",
            aktion: "altbestand",
            stufe: "achtung",
            befunde: [{ regel: "untergrenze", stufe: "achtung" }],
            regelIds: [],
            grundArt: "sonstiges",
            grund: DEMO_KLINIK_NACHTRAG_GRUND,
            ohneGrund: false,
            gelesen: true,
          },
        ];
      }
    }
  }
  return kopie;
}

/** @param {string} roh  Der Wert von --basis: https:// oder Loopback, ohne Zugangsdaten und Pfad. */
export function basisPruefen(roh) {
  let u;
  try { u = new URL(String(roh)); } catch { throw new Aufruffehler("--basis ist keine gültige Adresse."); }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  if (!(u.protocol === "https:" || (u.protocol === "http:" && loopback))) {
    throw new Aufruffehler("--basis muss mit https:// beginnen (http:// nur für 127.0.0.1/localhost).");
  }
  if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) {
    throw new Aufruffehler("--basis nennt nur Rechner und Port, ohne Zugangsdaten, Pfad oder Parameter.");
  }
  return u.origin;
}

/** @param {string[]} argv */
export function argumente(argv) {
  const a = {
    basis: null,
    raum: null,
    ausfuehren: false,
    dryRun: false,
    codeDatei: null,
    codeEingabe: false,
    sicherung: path.join(os.homedir(), ".local", "share", "centric-demo-sicherung"),
    hilfe: false,
  };
  const wert = (i, name) => {
    if (i + 1 >= argv.length || String(argv[i + 1]).startsWith("--")) {
      throw new Aufruffehler(`${name} braucht einen Wert.`);
    }
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--ausfuehren") a.ausfuehren = true;
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--code-eingabe") a.codeEingabe = true;
    else if (k === "--hilfe" || k === "-h") a.hilfe = true;
    else if (k === "--basis") a.basis = basisPruefen(wert(i++, k));
    else if (k === "--raum") a.raum = wert(i++, k);
    else if (k === "--code-datei") a.codeDatei = wert(i++, k);
    else if (k === "--sicherung") a.sicherung = wert(i++, k);
    else throw new Aufruffehler(`Unbekannte Angabe „${k.slice(0, 40)}“. Codes gehören nicht auf die Kommandozeile: --code-datei oder --code-eingabe.`);
  }
  if (a.hilfe) return a;
  if (!a.basis) throw new Aufruffehler("--basis fehlt (z. B. --basis https://app.centric-dienstplanung.de).");
  if (a.ausfuehren && a.dryRun) throw new Aufruffehler("Entweder --dry-run oder --ausfuehren, nicht beides.");
  if (a.raum !== null && !ERLAUBTE_RAEUME.includes(a.raum)) {
    throw new Aufruffehler(`--raum muss in der Allowlist (${ERLAUBTE_RAEUME.join(", ")}) liegen.`);
  }
  if (a.codeDatei && a.codeEingabe) throw new Aufruffehler("Entweder --code-datei oder --code-eingabe, nicht beides.");
  return a;
}

/** Zugangscodes aus einer Datei: nur für den Eigentümer lesbar (chmod 600), keine Symlinks, eine Zeile je Code. */
export function codesAusDatei(datei) {
  let st;
  try { st = lstatSync(datei); } catch { throw new Aufruffehler("Die Codedatei ist nicht lesbar."); }
  if (!st.isFile() || st.isSymbolicLink()) throw new Aufruffehler("Die Codedatei ist keine reguläre Datei.");
  if ((st.mode & 0o077) !== 0) throw new Aufruffehler("Die Codedatei ist für andere lesbar. Bitte „chmod 600“ und noch einmal.");
  const codes = readFileSync(datei, "utf8").split(/\r?\n/).map((z) => z.replace(/#.*$/, "").trim()).filter(Boolean);
  if (!codes.length) throw new Aufruffehler("Die Codedatei enthält keinen Code.");
  return codes;
}

/** Verdeckte Eingabe am Terminal (kein Echo). Ohne Terminal: Abbruch statt sichtbarer Eingabe. */
export function verdeckteEingabe(frage) {
  return new Promise((erfuellt, verworfen) => {
    const ein = process.stdin;
    if (!ein.isTTY || typeof ein.setRawMode !== "function") {
      return verworfen(new Aufruffehler("Verdeckte Eingabe ist ohne Terminal nicht möglich."));
    }
    process.stderr.write(frage);
    let text = "";
    ein.setRawMode(true); ein.resume(); ein.setEncoding("utf8");
    const ende = () => { ein.setRawMode(false); ein.pause(); ein.removeListener("data", beiZeichen); process.stderr.write("\n"); };
    const beiZeichen = (z) => {
      for (const c of z) {
        if (c === "\r" || c === "\n" || c === "\u0004") { ende(); return erfuellt(text.trim()); }
        if (c === "\u0003") { ende(); return verworfen(new Aufruffehler("Abgebrochen.")); }
        if (c === "\u007f" || c === "\b") text = text.slice(0, -1); else text += c;
      }
    };
    ein.on("data", beiZeichen);
  });
}

async function senden(f, basis, methode, pfad, rumpf, token) {
  const kopf = { accept: "application/json", origin: basis };
  if (rumpf !== undefined) kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  let antwort;
  try {
    antwort = await f(basis + pfad, {
      method: methode,
      headers: kopf,
      redirect: "manual",
      signal: AbortSignal.timeout(ZEITLIMIT),
      ...(rumpf !== undefined ? { body: JSON.stringify(rumpf) } : {}),
    });
  } catch (e) {
    throw new Error(`Keine Verbindung zu ${new URL(basis).host} (${e && e.name === "TimeoutError" ? "Zeitüberschreitung" : "Netzfehler"}).`);
  }
  if (antwort.status >= 300 && antwort.status < 400) throw new Error("Der Server leitet weiter; das Werkzeug folgt keiner Weiterleitung.");
  let daten = {};
  try { const t = await antwort.text(); daten = t ? JSON.parse(t) : {}; } catch { daten = {}; }
  return { status: antwort.status, daten: istObjekt(daten) ? daten : {} };
}

const grundText = (r) => `Status ${r.status}${typeof r.daten.fehler === "string" ? ` — ${r.daten.fehler.slice(0, 120)}` : ""}${typeof r.daten.text === "string" ? ` ${r.daten.text.slice(0, 160)}` : ""}`;
const stempel = (jetzt) => jetzt.toISOString().replace(/[-:]/g, "").replace(/\..*$/, "Z");

/** Sicherungskopie schreiben: Ordner 700, Datei 600, nie überschreiben. */
export function sicherungSchreiben(ordner, name, inhalt) {
  mkdirSync(ordner, { recursive: true, mode: 0o700 });
  try { chmodSync(ordner, 0o700); } catch { /* fremder Ordner: unten sichert Dateimodus */ }
  const datei = path.join(ordner, name);
  if (existsSync(datei)) throw new Error("Die Sicherungsdatei gibt es schon.");
  writeFileSync(datei, JSON.stringify(inhalt), { mode: 0o600, flag: "wx" });
  chmodSync(datei, 0o600);
  return datei;
}

/**
 * Führt den Lauf aus (Trockenlauf ist Standard; Schreiben nur bei `ausfuehren === true`).
 * @param {{ basis: string, raum: (string|null), ausfuehren: boolean, sicherung: string, codes: (string[]|null) }} o
 * @param {{ fetch?: typeof fetch, aus?: (z: string) => void, jetzt?: () => Date, sicherungFn?: typeof sicherungSchreiben }} [h]
 * @returns {Promise<{ ausgang: number, geaendert: number, noetig: number, backups: number, puts: number, fehler: number }>}
 */
export async function laufen(o, h = {}) {
  const f = h.fetch || globalThis.fetch;
  const aus = h.aus || ((z) => console.log(z));
  const jetzt = h.jetzt || (() => new Date());
  const sichern = h.sicherungFn || sicherungSchreiben;
  const zielRaeume = o.raum ? [o.raum] : [...ERLAUBTE_RAEUME];
  for (const r of zielRaeume) {
    if (!ERLAUBTE_RAEUME.includes(r)) throw new Aufruffehler(`Raum „${r}“ ist nicht erlaubt.`);
  }

  let fehler = 0;
  let noetigGesamt = 0;
  let geaendertGesamt = 0;
  let backups = 0;
  let puts = 0;
  let nr = 0;
  let rateLimited = false;

  /** @type {{ name: string, raum: (string|null), oeffnen: () => Promise<{ token: string, name: string, raum: (string|null) } | { fehler: string, rateLimited?: boolean }> }[]} */
  const zugaenge = [];
  if (o.codes) {
    o.codes.forEach((code, i) => zugaenge.push({
      name: `Code ${i + 1}`,
      raum: o.raum,
      oeffnen: async () => {
        const r = await senden(f, o.basis, "POST", "/api/anmelden", { zugangscode: code });
        if (r.status === 429) return { fehler: "HTTP 429 — Gesamtabbruch fail-closed (keine Wiederholung).", rateLimited: true };
        if (r.status !== 200 || !r.daten.token) {
          return { fehler: r.daten.zweifaktor ? "Zweiter Faktor erforderlich — abgelehnt." : `Anmeldung abgewiesen (${grundText(r)})` };
        }
        if (r.daten.demo !== true) return { fehler: "Der Zugang ist kein Demozugang — nichts geändert." };
        const gemeldeterRaum = typeof r.daten.bestand === "string" ? r.daten.bestand : null;
        if (gemeldeterRaum !== null && !zielRaeume.includes(gemeldeterRaum)) {
          return { fehler: `Raum „${gemeldeterRaum}“ ist nicht erlaubt — nichts geändert.` };
        }
        return { token: r.daten.token, name: String(r.daten.name || `Code ${i + 1}`), raum: gemeldeterRaum || o.raum };
      },
    }));
  } else {
    const l = await senden(f, o.basis, "GET", "/api/demos");
    if (l.status === 429) throw new Error("GET /api/demos lieferte HTTP 429 — Abbruch fail-closed.");
    if (l.status !== 200 || !Array.isArray(l.daten.demos)) {
      throw new Error(`Die Demozugänge ließen sich nicht lesen (${grundText(l)}).`);
    }
    const kandidat = l.daten.demos.filter((d) => (
      istObjekt(d)
      && typeof d.bestand === "string"
      && zielRaeume.includes(d.bestand)
      && typeof d.id === "string"
      && d.id.length > 0
      && (d.rolle === "leitung" || d.rolle === "planer")
    ));
    // Je Raum/Betrieb bevorzugt `leitung`, um doppelte 409-Rennen zu vermeiden.
    const mitLeitung = new Set(kandidat.filter((d) => d.rolle === "leitung").map((d) => `${d.bestand}:${d.mandantId ?? d.betrieb ?? ""}`));
    const meine = kandidat.filter((d) => d.rolle === "leitung" || !mitLeitung.has(`${d.bestand}:${d.mandantId ?? d.betrieb ?? ""}`));
    if (!meine.length) {
      throw new Error(`Keine offenen Demozugänge für ${zielRaeume.join(", ")} (Demo abgeschaltet oder zurückgezogen?).`);
    }
    for (const d of meine) {
      zugaenge.push({
        name: String(d.name || d.id),
        raum: d.bestand,
        oeffnen: async () => {
          const r = await senden(f, o.basis, "POST", "/api/demo", { id: d.id });
          if (r.status === 429) return { fehler: "HTTP 429 — Gesamtabbruch fail-closed (keine Wiederholung).", rateLimited: true };
          if (r.status !== 200 || !r.daten.token) return { fehler: `Demozugang nicht zu öffnen (${grundText(r)})` };
          if (r.daten.demo !== true) return { fehler: "Der Zugang meldet kein demo=true — nichts geändert." };
          return { token: r.daten.token, name: String(r.daten.name || d.name || d.id), raum: d.bestand };
        },
      });
    }
  }

  aus(`${o.ausfuehren ? "AUSFÜHREN" : "TROCKENLAUF (nichts wird geschrieben)"} — ${zugaenge.length} Zugang/Zugänge, Räume ${zielRaeume.join(", ")}, Server ${new URL(o.basis).host}`);

  for (const z of zugaenge) {
    if (rateLimited) break;
    nr += 1;
    const s = await z.oeffnen().catch((e) => ({ fehler: e.message }));
    if ("fehler" in s) {
      aus(`✗ ${z.name}: ${s.fehler}`);
      fehler += 1;
      if (s.rateLimited === true) { rateLimited = true; break; }
      continue;
    }
    const token = s.token;
    try {
      if (!s.raum || !ERLAUBTE_RAEUME.includes(s.raum) || !zielRaeume.includes(s.raum)) {
        aus(`✗ ${s.name}: Zielraum nicht eindeutig in der Demo-Allowlist (nutze --raum).`);
        fehler += 1;
        continue;
      }
      const raum = s.raum;
      for (let versuch = 1; versuch <= 2; versuch += 1) {
        const g = await senden(f, o.basis, "GET", "/api/bestand", undefined, token);
        if (g.status === 429) { aus(`✗ ${s.name}: HTTP 429 beim Lesen — Gesamtabbruch fail-closed.`); fehler += 1; rateLimited = true; break; }
        if (g.status !== 200 || !istObjekt(g.daten.bestand) || !Array.isArray(g.daten.bestand.mandanten)) {
          aus(`✗ ${s.name}: Bestand nicht lesbar (${grundText(g)})`); fehler += 1; break;
        }
        if (g.daten.demo !== true) { aus(`✗ ${s.name}: Server meldet keinen Demozugang — nichts geändert.`); fehler += 1; break; }
        if (g.daten.schreiben !== "voll") { aus(`✗ ${s.name}: kein volles Schreibrecht (${String(g.daten.schreiben)}) — nichts geändert.`); fehler += 1; break; }
        const antwortRaum = typeof g.daten.raum === "string"
          ? g.daten.raum
          : (typeof g.daten.bestand.raum === "string" ? g.daten.bestand.raum : null);
        if (antwortRaum !== null && antwortRaum !== raum) {
          aus(`✗ ${s.name}: Serverraum „${antwortRaum}“ weicht von ${raum} ab — nichts geändert.`); fehler += 1; break;
        }

        const bestand = g.daten.bestand;
        const planErg = bestandAltbestandPlan(raum, bestand.mandanten);
        if (!planErg.ok) { aus(`✗ ${s.name}: ${planErg.fehler}`); fehler += 1; break; }

        for (const { mandant, aenderungen } of planErg.plaene) {
          aus(`• ${s.name} [${raum}] — ${String(mandant.name || mandant.id).slice(0, 60)}: ${aenderungen.length ? `${aenderungen.length} Korrektur(en)` : "bereits aktuell"}`);
          for (const a of aenderungen) aus(`    ${a.typ} · ${a.feld}: ${JSON.stringify(a.alt)} → ${JSON.stringify(a.neu)}`);
        }
        noetigGesamt += planErg.gesamt;
        if (!planErg.gesamt || !o.ausfuehren) break;

        const datei = sichern(
          o.sicherung,
          `${raum}-${stempel(jetzt())}-zugang${nr}-v${versuch}.json`,
          { erstellt: jetzt().toISOString(), server: new URL(o.basis).host, raum, zugang: s.name, etag: g.daten.etag ?? null, bestand },
        );
        backups += 1;
        aus(`  Sicherung: ${datei} (Rechte 600)`);

        const neu = {
          ...bestand,
          mandanten: planErg.plaene.map(({ mandant, aenderungen }) => (
            aenderungen.length ? planAnwenden(mandant, aenderungen) : mandant
          )),
        };
        const hatKlinikAltbestand = planErg.plaene.some(({ aenderungen }) =>
          aenderungen.some((a) => a.typ === "demo-klinik-pk-pf-03"),
        );
        const putRumpf = {
          bestand: neu,
          etag: g.daten.etag,
          ...(hatKlinikAltbestand ? { nachtrag: { [DEMO_KLINIK_SCHLUESSEL]: DEMO_KLINIK_NACHTRAG_GRUND } } : {}),
        };
        puts += 1;
        const p = await senden(f, o.basis, "PUT", "/api/bestand", putRumpf, token);
        if (p.status === 429) { aus(`✗ ${s.name}: HTTP 429 beim Schreiben — Gesamtabbruch fail-closed.`); fehler += 1; rateLimited = true; break; }
        if (p.status === 409 && p.daten.code !== "ABWEICHUNG_VERGANGEN" && !Array.isArray(p.daten.fachbefunde) && versuch === 1) { aus("  ETag-Konflikt (409) — ein frischer Neuversuch."); continue; }
        if (p.status !== 200 || p.daten.ok === false) { aus(`✗ ${s.name}: Schreiben abgewiesen (${grundText(p)})`); fehler += 1; break; }

        const k = await senden(f, o.basis, "GET", "/api/bestand", undefined, token);
        if (k.status === 429) { aus(`✗ ${s.name}: HTTP 429 beim Zurücklesen — Gesamtabbruch fail-closed.`); fehler += 1; rateLimited = true; break; }
        const pruef = k.status === 200 && istObjekt(k.daten.bestand) && Array.isArray(k.daten.bestand.mandanten)
          ? bestandAltbestandPlan(raum, k.daten.bestand.mandanten)
          : { ok: false, gesamt: -1 };
        if (pruef.ok && pruef.gesamt === 0) {
          aus(`✓ ${s.name} [${raum}]: ${planErg.gesamt} Korrektur(en) gespeichert und beim Zurücklesen bestätigt`);
          geaendertGesamt += planErg.gesamt;
        } else {
          aus(`✗ ${s.name}: geschrieben, aber Rückleseprüfung nicht sauber (${pruef.ok ? `${pruef.gesamt} offen` : "Lesen/Prüfung fehlgeschlagen"})`);
          fehler += 1;
        }
        break;
      }
    } catch (e) {
      aus(`✗ ${s.name}: ${e && e.message ? String(e.message).slice(0, 200) : "Fehler"}`);
      fehler += 1;
    } finally {
      if (!rateLimited) {
        await senden(f, o.basis, "POST", "/api/abmelden", {}, token).catch(() => {});
      }
    }
    if (rateLimited) break;
  }

  aus(o.ausfuehren
    ? `Fertig: ${geaendertGesamt} Korrektur(en) geschrieben, ${backups} Sicherung(en), ${fehler} Fehler.`
    : `Trockenlauf beendet: ${noetigGesamt} Korrektur(en) geplant${noetigGesamt ? " — mit --ausfuehren schreiben" : ""}${fehler ? `, ${fehler} Fehler` : ""}.`);
  return { ausgang: fehler ? 1 : 0, geaendert: geaendertGesamt, noetig: noetigGesamt, backups, puts, fehler };
}

async function haupt() {
  let a;
  try { a = argumente(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof Aufruffehler)) throw e;
    console.error(`Aufruf: ${e.message}\n(Siehe Kopf von werkzeug/demo-altbestand-korrigieren.mjs.)`);
    return 2;
  }
  if (a.hilfe) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^[/#!*\s]*/m, ""));
    return 0;
  }
  try {
    let codes = null;
    if (a.codeDatei) codes = codesAusDatei(a.codeDatei);
    else if (a.codeEingabe) {
      codes = [];
      for (;;) {
        const c = await verdeckteEingabe(`Zugangscode ${codes.length + 1} (leer = fertig): `);
        if (!c) break;
        codes.push(c);
      }
      if (!codes.length) throw new Aufruffehler("Kein Code eingegeben.");
    }
    return (await laufen({ basis: a.basis, raum: a.raum, ausfuehren: a.ausfuehren, sicherung: a.sicherung, codes })).ausgang;
  } catch (e) {
    if (e instanceof Aufruffehler) { console.error(`Aufruf: ${e.message}`); return 2; }
    console.error(`Fehler: ${e && e.message ? String(e.message).slice(0, 300) : "unbekannt"}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await haupt());
