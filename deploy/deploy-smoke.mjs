/* ==========================================================================
   deploy-smoke.mjs — anmeldefreie Probe nach dem Start (WP-31)

   Läuft IM neuen Container (deploy.sh: docker exec -i … node - < diese
   Datei), weil der Container keinen Port veröffentlicht. Braucht nur das
   eingebaute fetch, keine Abhängigkeit, keinen Zugang, schreibt nichts.

   Geprüft:
     1. GET  /gesund                    200
     2. GET  /api/bestand  ohne Sitzung 401
     3. PUT  /api/bestand  ohne Sitzung 401   (verändert nichts)
     4. POST /api/stempeln ohne Sitzung 401   (verändert nichts)
     5. GET  /  Sicherheitsköpfe: content-security-policy,
        strict-transport-security, x-content-type-options: nosniff,
        x-frame-options, referrer-policy, permissions-policy
     6. Bundle: / ist HTML mit mindestens einem /assets/*.js, und dieses
        lädt mit 200 und JavaScript-Inhaltstyp

   Ausgabe: je Prüfung eine Zeile „ok …“ oder „FEHLER …“, zuletzt
   „SMOKE OK“ oder „SMOKE FEHLGESCHLAGEN“. Exit 0 nur, wenn alles stimmt.

   Basis: CENTRIC_SMOKE_BASIS (Vorgabe http://127.0.0.1:3000).

   Außenabruf und Beobachtung (RST-7): Derselbe Smoke läuft von außen über
   die Domain (CENTRIC_SMOKE_BASIS=https://<domain>, Produktionsweg §3.6
   Phasen 2 und 3, bis T0+24 h wiederholt). Die Zeile zu /gesund nennt die
   Stufe, die /gesund nach außen zeigt (ok oder warnung; kritisch = 503).
   Mit CENTRIC_SMOKE_PROTOKOLL=<datei> hängt jeder Lauf genau eine
   JSON-Zeile an: {zeit, ergebnis, gesund, fehler} — fehler sind nur die
   Namen der Prüfungen. Keine Basis, kein Host, kein Port, keine
   Fehlermeldung (das Protokoll darf in die Ablage). Ist die Datei nicht
   beschreibbar, schlägt der Lauf fehl. Ohne die Variable (deploy.sh im
   Container) wird nichts geschrieben.

   Zugangsbeschränkung (Live-QA): CENTRIC_APP_ZUGANG=<64 Hexzeichen> setzt
   den Kopf x-centric-zugang und prüft zuerst „ohne Zugang 403“ (siehe unten).

   P0-Freigaben (dynamisch, Rückfall vor #219): Wertet optional über
   ../server/lib/betreiber-freigaben.mjs die 13 P0-Sperren inkl. der 6
   kommerziellen 01.02.2027-Schalter, LOESCHWIRKUNG_FREIGEGEBEN und
   REGELREGISTER_WIRKSAM (Schutz-Overlay, blockiert nie) ohne Geheimnisse aus.
   Mit --freigaben-gesperrt (oder CENTRIC_FREIGABEN_ERWARTET=gesperrt) schlägt
   der Smoke fehl, falls kommerzielle 01.02.2027-Schalter oder
   LOESCHWIRKUNG_FREIGEGEBEN aktiv sind. Die Ausgabezeile nutzt „info“, damit
   die bestehende Zählung der „ok“-Zeilen und das Protokollformat unverändert
   bleiben.
   ========================================================================== */

import { appendFileSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const P0_KOMMERZ_SCHALTER = Object.freeze([
  "LIVE_ZAHLUNG_FREIGEGEBEN",
  "BUCHUNG_AKTIV",
  "SEPA_AUTO_EINZUG_ERLAUBT",
  "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
  "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  "AUTO_MAHNUNG_LIVE_FREIGEGEBEN",
]);
export const P0_LOESCH_SCHALTER = Object.freeze(["LOESCHWIRKUNG_FREIGEGEBEN"]);
export const P0_SCHUTZ_OVERLAY_SCHALTER = Object.freeze(["REGELREGISTER_WIRKSAM"]);
export const P0_DEPLOY_SCHALTER = Object.freeze([
  ...P0_KOMMERZ_SCHALTER,
  ...P0_LOESCH_SCHALTER,
  ...P0_SCHUTZ_OVERLAY_SCHALTER,
]);

const P0_KOMMERZ_SET = new Set(P0_KOMMERZ_SCHALTER);
const P0_LOESCH_SET = new Set(P0_LOESCH_SCHALTER);
const P0_SCHUTZ_SET = new Set(P0_SCHUTZ_OVERLAY_SCHALTER);
const ERLAUBTE_QUELLEN = new Set(["snapshot", "env", "notaus", "default"]);
const ERLAUBTE_NOTAUS_QUELLEN = new Set(["env", "snapshot", "integritaet"]);

function schluesselZuDateiname(schluessel) {
  let aus = "";
  for (const byte of Buffer.from(String(schluessel), "utf8")) {
    const z = String.fromCharCode(byte);
    aus += /[A-Za-z0-9_-]/.test(z) ? z : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return aus + ".json";
}

function readOnlyFreigabenStore(datenVerz, standardSchluessel) {
  return {
    async get(schluessel) {
      const name = typeof schluessel === "string" && schluessel.length > 0 && schluessel.length <= 120
        ? schluessel
        : standardSchluessel;
      const datei = path.join(datenVerz, "centric", schluesselZuDateiname(name));
      let text;
      try {
        text = await readFile(datei, "utf8");
      } catch (e) {
        if (e && e.code === "ENOENT") return null;
        throw e;
      }
      const umschlag = JSON.parse(text);
      if (!umschlag || typeof umschlag !== "object" || umschlag.fassung !== 1 || !Object.hasOwn(umschlag, "daten")) {
        throw new Error("Ablage-Umschlag ungueltig");
      }
      return umschlag.typ === "text" && typeof umschlag.daten === "string"
        ? JSON.parse(umschlag.daten)
        : umschlag.daten;
    },
  };
}

function betreiberFreigabenKandidaten() {
  const liste = [];
  if (import.meta.url.startsWith("file:")) {
    const modulPfad = fileURLToPath(import.meta.url);
    if (!/\[(?:eval\d*|stdin)\]$/.test(modulPfad)) {
      liste.push(new URL("../server/lib/betreiber-freigaben.mjs", import.meta.url).href);
    }
  }
  liste.push(pathToFileURL(path.resolve(process.cwd(), "server/lib/betreiber-freigaben.mjs")).href);
  return [...new Set(liste)];
}

function istModulFehlend(err) {
  const code = err && typeof err === "object" ? err.code : "";
  return code === "ERR_MODULE_NOT_FOUND" || code === "ENOENT" || code === "ERR_UNSUPPORTED_DIR_IMPORT";
}

function schalterGruppe(name) {
  if (P0_KOMMERZ_SET.has(name)) return "kommerziell";
  if (P0_LOESCH_SET.has(name)) return "loeschwirkung";
  if (P0_SCHUTZ_SET.has(name)) return "schutz-overlay";
  return "weitere";
}

async function ladeFreigabenModul() {
  for (const url of betreiberFreigabenKandidaten()) {
    try {
      const mod = await import(/* @vite-ignore */ url);
      return { ok: true, mod };
    } catch (err) {
      if (istModulFehlend(err) && (!err || !err.url || err.url === url)) continue;
      return { ok: false, fehlerCode: "MODUL_LADEFEHLER" };
    }
  }
  return { ok: false, fehlerCode: "MODUL_NICHT_VORHANDEN" };
}

/** Formatiert das Prüfergebnis kompakt und frei von Geheimnissen oder Freitext. */
export function freigabenZeileFormatieren(ergebnis) {
  if (!ergebnis || !ergebnis.modulVorhanden) {
    if (ergebnis && ergebnis.quelle === "fehler") {
      return `Fehler (${ergebnis.fehlerCode || "MODUL_LADEFEHLER"})`;
    }
    return "statisch-fallback (betreiber-freigaben.mjs vor #219 nicht vorhanden); kommerziell=0/6 loeschwirkung=aus regelregister=aus";
  }
  if (!ergebnis.integritaetOk) {
    return `Not-Aus (${ergebnis.fehlerCode || "HASHKETTE_UNGUELTIG"}) — alle Schalter fail-closed gesperrt`;
  }
  const notAusTeil = ergebnis.notAus ? `notAus=an(${ergebnis.notAusQuelle || "aktiv"}) ` : "";
  const kommerzTeil = ergebnis.kommerziellAktiv.length
    ? `${ergebnis.kommerziellAktiv.length}/6(${ergebnis.kommerziellAktiv.join(",")})`
    : "0/6";
  const loeschTeil = ergebnis.loeschwirkungAktiv ? "an" : "aus";
  const regelTeil = ergebnis.regelregisterWirksam ? "an(schutz-overlay)" : "aus";
  const basis = `${notAusTeil}dynamisch aktiv=${ergebnis.anzahlAktiv}/${ergebnis.gesamt} kommerziell=${kommerzTeil} loeschwirkung=${loeschTeil} regelregister=${regelTeil}`;
  return ergebnis.blocker.length ? `${basis}; gesperrt-erwartet: ${ergebnis.blocker.join(",")}` : basis;
}

/**
 * Wertet die 13 P0-Sperren (inkl. 6 kommerzieller 01.02.2027-Schalter,
 * LOESCHWIRKUNG_FREIGEGEBEN und REGELREGISTER_WIRKSAM) dynamisch über
 * ../server/lib/betreiber-freigaben.mjs aus. Fällt vor Merge #219 sauber
 * auf eine statische Meldung zurück. REGELREGISTER_WIRKSAM=true blockiert nie.
 * Gibt niemals Geheimnisse, Rohwerte oder Freitext zurück.
 */
export async function pruefeBetreiberFreigaben(optionen = {}) {
  const datenVerz = optionen && typeof optionen.datenVerz === "string" && optionen.datenVerz
    ? optionen.datenVerz
    : null;
  const erwarteGesperrt = Boolean(optionen && optionen.erwarteGesperrt);

  const geladen = await ladeFreigabenModul();
  if (!geladen.ok) {
    if (geladen.fehlerCode === "MODUL_NICHT_VORHANDEN") {
      const schalter = {};
      for (const name of P0_DEPLOY_SCHALTER) {
        schalter[name] = { name, gruppe: schalterGruppe(name), aktiv: false, quelle: "statisch-fallback" };
      }
      const ergebnis = {
        ok: true,
        modulVorhanden: false,
        quelle: "statisch-fallback",
        fehlerCode: null,
        snapshotGeladen: false,
        integritaetOk: null,
        notAus: false,
        notAusQuelle: null,
        gesamt: P0_DEPLOY_SCHALTER.length,
        anzahlAktiv: 0,
        anzahlGesperrt: P0_DEPLOY_SCHALTER.length,
        kommerziellAktiv: [],
        loeschwirkungAktiv: false,
        regelregisterWirksam: false,
        schutzOverlayAktiv: [],
        blocker: [],
        hinweis: "",
        schalter,
      };
      ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
      return ergebnis;
    }
    const ergebnis = {
      ok: false,
      modulVorhanden: false,
      quelle: "fehler",
      fehlerCode: "MODUL_LADEFEHLER",
      snapshotGeladen: false,
      integritaetOk: false,
      notAus: true,
      notAusQuelle: "integritaet",
      gesamt: 0,
      anzahlAktiv: 0,
      anzahlGesperrt: 0,
      kommerziellAktiv: [],
      loeschwirkungAktiv: false,
      regelregisterWirksam: false,
      schutzOverlayAktiv: [],
      blocker: ["MODUL_LADEFEHLER"],
      hinweis: "",
      schalter: {},
    };
    ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
    return ergebnis;
  }

  const mod = geladen.mod;
  if (!mod || typeof mod.freigabenStatus !== "function" || typeof mod.istFreigegeben !== "function") {
    const ergebnis = {
      ok: false,
      modulVorhanden: false,
      quelle: "fehler",
      fehlerCode: "MODUL_LADEFEHLER",
      snapshotGeladen: false,
      integritaetOk: false,
      notAus: true,
      notAusQuelle: "integritaet",
      gesamt: 0,
      anzahlAktiv: 0,
      anzahlGesperrt: 0,
      kommerziellAktiv: [],
      loeschwirkungAktiv: false,
      regelregisterWirksam: false,
      schutzOverlayAktiv: [],
      blocker: ["MODUL_LADEFEHLER"],
      hinweis: "",
      schalter: {},
    };
    ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
    return ergebnis;
  }

  const storeSchluessel = typeof mod.FREIGABEN_STORE_SCHLUESSEL === "string" && mod.FREIGABEN_STORE_SCHLUESSEL
    ? mod.FREIGABEN_STORE_SCHLUESSEL
    : "betreiber-freigaben";
  const snapshotKey = typeof mod.FREIGABEN_SNAPSHOT_GLOBAL === "string" && mod.FREIGABEN_SNAPSHOT_GLOBAL
    ? mod.FREIGABEN_SNAPSHOT_GLOBAL
    : "__CENTRIC_BETREIBER_FREIGABEN__";
  const sollLaden = Boolean(datenVerz && typeof mod.ladeFreigabenSnapshot === "function");
  const hatteSnapshot = Object.hasOwn(globalThis, snapshotKey);
  const vorherSnapshot = globalThis[snapshotKey];

  let speicherStand = null;
  let status;
  const schalter = {};
  const alleNamen = Array.isArray(mod.FREIGABEN_NAMEN) && mod.FREIGABEN_NAMEN.length
    ? mod.FREIGABEN_NAMEN
    : P0_DEPLOY_SCHALTER;

  try {
    if (sollLaden) {
      speicherStand = await mod.ladeFreigabenSnapshot(readOnlyFreigabenStore(datenVerz, storeSchluessel));
    }
    status = mod.freigabenStatus();
    for (const name of alleNamen) {
      const rohQuelle = status && status.schalter && status.schalter[name] ? status.schalter[name].quelle : "default";
      const quelle = ERLAUBTE_QUELLEN.has(rohQuelle) ? rohQuelle : "unbekannt";
      schalter[name] = {
        name,
        gruppe: schalterGruppe(name),
        aktiv: mod.istFreigegeben(name) === true,
        quelle,
      };
    }
  } finally {
    if (sollLaden) {
      if (hatteSnapshot) globalThis[snapshotKey] = vorherSnapshot;
      else delete globalThis[snapshotKey];
    }
  }

  const integritaetOk = status.integritaetOk !== false && (!speicherStand || speicherStand.ok !== false);
  const notAus = status.notAus === true || !integritaetOk;
  const notAusQuelle = status.notAusQuelle && ERLAUBTE_NOTAUS_QUELLEN.has(status.notAusQuelle)
    ? status.notAusQuelle
    : (!integritaetOk ? "integritaet" : null);

  let fehlerCode = null;
  const blocker = [];
  if (!integritaetOk) {
    fehlerCode = speicherStand && speicherStand.fehler === "HASHKETTE_UNGUELTIG"
      ? "HASHKETTE_UNGUELTIG"
      : (speicherStand && speicherStand.ok === false ? "STORE_LESEFEHLER" : "HASHKETTE_UNGUELTIG");
    blocker.push(fehlerCode);
  }

  const kommerziellAktiv = P0_KOMMERZ_SCHALTER.filter((name) => schalter[name] && schalter[name].aktiv);
  const loeschwirkungAktiv = Boolean(schalter.LOESCHWIRKUNG_FREIGEGEBEN && schalter.LOESCHWIRKUNG_FREIGEGEBEN.aktiv);
  const regelregisterWirksam = Boolean(schalter.REGELREGISTER_WIRKSAM && schalter.REGELREGISTER_WIRKSAM.aktiv);
  const schutzOverlayAktiv = P0_SCHUTZ_OVERLAY_SCHALTER.filter((name) => schalter[name] && schalter[name].aktiv);
  const anzahlAktiv = alleNamen.reduce((summe, name) => summe + (schalter[name] && schalter[name].aktiv ? 1 : 0), 0);

  if (integritaetOk && erwarteGesperrt) {
    if (kommerziellAktiv.length) {
      fehlerCode = "KOMMERZ_SCHALTER_AKTIV";
      blocker.push(...kommerziellAktiv);
    }
    if (loeschwirkungAktiv) {
      if (!fehlerCode) fehlerCode = "LOESCHWIRKUNG_AKTIV";
      blocker.push("LOESCHWIRKUNG_FREIGEGEBEN");
    }
  }

  const ergebnis = {
    ok: blocker.length === 0,
    modulVorhanden: true,
    quelle: "betreiber-freigaben",
    fehlerCode,
    snapshotGeladen: status.snapshotGeladen === true,
    integritaetOk,
    notAus,
    notAusQuelle,
    gesamt: alleNamen.length,
    anzahlAktiv,
    anzahlGesperrt: alleNamen.length - anzahlAktiv,
    kommerziellAktiv,
    loeschwirkungAktiv,
    regelregisterWirksam,
    schutzOverlayAktiv,
    blocker,
    hinweis: "",
    schalter,
  };
  ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
  return ergebnis;
}

function istDirektaufruf() {
  if (!import.meta.url.startsWith("file:")) return true;
  const modulPfad = fileURLToPath(import.meta.url);
  if (/\[(?:eval\d*|stdin)\]$/.test(modulPfad) || modulPfad.endsWith("/-")) return true;
  if (!process.argv[1]) return false;
  const argPfad = path.resolve(process.argv[1]);
  if (argPfad === modulPfad) return true;
  try { return realpathSync(argPfad) === realpathSync(modulPfad); } catch { return false; }
}

if (istDirektaufruf()) {
  const BASIS = (process.env.CENTRIC_SMOKE_BASIS || "http://127.0.0.1:3000").replace(/\/+$/, "");
  const ZEIT = 10_000;
  const PROTOKOLL = process.env.CENTRIC_SMOKE_PROTOKOLL || "";
  const ERWARTE_GESPERRT = process.argv.slice(2).includes("--freigaben-gesperrt")
    || process.env.CENTRIC_FREIGABEN_ERWARTET === "gesperrt";
  /* Zugangsbeschränkung der geschützten Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): Mit CENTRIC_APP_ZUGANG (genau 64 Zeichen
     0-9a-f) trägt jede Anfrage den Kopf x-centric-zugang, und vorweg wird geprüft, dass Caddy eine Anfrage OHNE ihn mit 403
     abweist. Nur mit https-Basis (der Wert geht nie im Klartext über das Netz); falsche Form oder http: Exit 2, kein Netzaufruf,
     kein Protokoll. Der Wert erscheint in keiner Ausgabe. Ohne die Variable (deploy.sh im Container) unverändert. */
  const ZUGANG = process.env.CENTRIC_APP_ZUGANG || "";
  if (ZUGANG && (!/^[0-9a-f]{64}$/.test(ZUGANG) || !BASIS.startsWith("https://"))) {
    console.log("FEHLER  CENTRIC_APP_ZUGANG: erwartet genau 64 Zeichen 0-9a-f und eine https-Basis; nichts gesendet");
    process.exit(2);
  }
  let fehler = 0;
  const namen = [];
  let stufe = null;

  const ok = (t) => console.log(`ok      ${t}`);
  const schlecht = (t, name) => { fehler++; namen.push(name); console.log(`FEHLER  ${t}`); };

  async function holen(pfad, init = {}, mitZugang = true) {
    const headers = { ...(init.headers || {}), ...(ZUGANG && mitZugang ? { "x-centric-zugang": ZUGANG } : {}) };
    return fetch(BASIS + pfad, { redirect: "manual", signal: AbortSignal.timeout(ZEIT), ...init, headers });
  }

  if (ZUGANG) {
    try {
      const r = await holen("/gesund", {}, false);
      await r.arrayBuffer().catch(() => {});
      if (r.status === 403) ok("GET /gesund ohne Proxy-Zugang: 403 (Zugangsbeschränkung greift)");
      else schlecht(`GET /gesund ohne Proxy-Zugang: ${r.status}, erwartet 403`, "ohne Proxy-Zugang");
    } catch (e) { schlecht(`GET /gesund ohne Proxy-Zugang: ${e && e.message ? e.message : e}`, "ohne Proxy-Zugang"); }
  }

  async function status(name, pfad, init, soll) {
    try {
      const r = await holen(pfad, init);
      await r.arrayBuffer().catch(() => {});
      if (r.status === soll) ok(`${name}: ${r.status}`);
      else schlecht(`${name}: ${r.status}, erwartet ${soll}`, name);
    } catch (e) { schlecht(`${name}: ${e && e.message ? e.message : e}`, name); }
  }

  try {
    const r = await holen("/gesund");
    const text = await r.text().catch(() => "");
    try { const s = JSON.parse(text).status; if (typeof s === "string" && /^[a-z]{1,20}$/.test(s)) stufe = s; } catch { /* keine Stufe */ }
    if (r.status === 200) ok(`GET /gesund: 200 (Stufe ${stufe ?? "unbekannt"})`);
    else schlecht(`GET /gesund: ${r.status}, erwartet 200 (Stufe ${stufe ?? "unbekannt"})`, "GET /gesund");
  } catch (e) { schlecht(`GET /gesund: ${e && e.message ? e.message : e}`, "GET /gesund"); }
  await status("GET /api/bestand ohne Sitzung", "/api/bestand", {}, 401);
  await status("PUT /api/bestand ohne Sitzung", "/api/bestand",
    { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" }, 401);
  await status("POST /api/stempeln ohne Sitzung", "/api/stempeln",
    { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }, 401);

  try {
    const r = await holen("/");
    const html = await r.text();
    if (r.status !== 200) schlecht(`GET /: ${r.status}`, "GET /");
    const k = (n) => r.headers.get(n) || "";
    const koepfe = [
      ["content-security-policy", (w) => w.length > 0],
      ["strict-transport-security", (w) => /max-age=\d{7,}/.test(w)],
      ["x-content-type-options", (w) => w.toLowerCase() === "nosniff"],
      ["x-frame-options", (w) => w.length > 0],
      ["referrer-policy", (w) => w.length > 0],
      ["permissions-policy", (w) => w.length > 0],
    ];
    for (const [n, pruef] of koepfe) {
      if (pruef(k(n))) ok(`Kopf ${n}`);
      else schlecht(`Kopf ${n} fehlt oder unpassend: "${k(n)}"`, `Kopf ${n}`);
    }
    const m = html.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/);
    if (!m) schlecht("Bundle: kein /assets/*.js in /", "Bundle");
    else {
      const b = await holen(m[1]);
      const typ = b.headers.get("content-type") || "";
      const inhalt = await b.arrayBuffer();
      if (b.status === 200 && /javascript/.test(typ) && inhalt.byteLength > 1000)
        ok(`Bundle ${m[1]} (${inhalt.byteLength} Bytes)`);
      else schlecht(`Bundle ${m[1]}: ${b.status}, ${typ}, ${inhalt.byteLength} Bytes`, "Bundle");
    }
  } catch (e) { schlecht(`GET /: ${e && e.message ? e.message : e}`, "GET /"); }

  const freigaben = await pruefeBetreiberFreigaben({
    datenVerz: process.env.CENTRIC_DATEN || null,
    erwarteGesperrt: ERWARTE_GESPERRT,
  });
  if (freigaben.ok) console.log(`info    P0-Freigaben: ${freigaben.hinweis}`);
  else schlecht(`P0-Freigaben: ${freigaben.hinweis}`, "P0-Freigaben");

  if (PROTOKOLL) {
    const zeile = { zeit: new Date().toISOString(), ergebnis: fehler ? "fehlgeschlagen" : "ok", gesund: stufe, fehler: namen };
    try { appendFileSync(PROTOKOLL, JSON.stringify(zeile) + "\n"); }
    catch (e) { schlecht(`Protokoll nicht geschrieben: ${e && e.code ? e.code : e}`, "Protokoll"); }
  }

  console.log(fehler ? `SMOKE FEHLGESCHLAGEN (${fehler})` : "SMOKE OK");
  process.exitCode = fehler ? 1 : 0;
}
