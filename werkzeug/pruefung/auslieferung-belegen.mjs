#!/usr/bin/env node
/* ==========================================================================
   AUSLIEFERUNG-BELEGEN — Lesender Soll/Ist-Nachweis (nie raten!)

   Vergleicht Ziel-Commit, laufendes App-Image/Digest/Revision, Website
   DIST-SHA256, freigegebene Nicht-Geheim-Schalter und UI-Beleg nebeneinander.
   Jede nicht unmittelbar belegte Spalte gibt ausdrücklich OFFEN aus.

   Aufruf:
     node werkzeug/pruefung/auslieferung-belegen.mjs \
       --produktiv-json <pfad/PRODUKTION.json> \
       [--ziel-sha <sha>] [--live-image <imgRef>] [--live-digest <sha256:...>] \
       [--live-rev <sha>] [--website-dist-sha256 <hex>] \
       [--website-soll-sha256 <hex>] [--schalter-json <pfad>] \
       [--ui-beleg <text>] [--json] [--streng]

   Exit-Code:
     0 = keine bestätigte Abweichung (OFFEN erlaubt ohne --streng)
     1 = bestätigte Abweichung (oder OFFEN bei --streng)
     2 = ungültige Argumente / Datei nicht lesbar
   ========================================================================== */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const OFFEN = "OFFEN";
const GEHEIM_MUSTER = /pfeffer|secret|token|pass|seed|totp|key|private|cookie|auth|credential/i;
const SHA_RE = /^[0-9a-f]{7,40}$/i;
const HEX64_RE = /^[0-9a-f]{64}$/i;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/i;

function parseArgs(argv) {
  const opts = {
    produktivJson: null,
    zielSha: null,
    liveImage: null,
    liveDigest: null,
    liveRev: null,
    websiteDistSha256: null,
    websiteSollSha256: null,
    schalterJson: null,
    uiBeleg: null,
    json: false,
    streng: false,
  };
  const nextVal = (i, flag) => {
    if (i + 1 >= argv.length) throw new Error(`Wert fehlt für ${flag}`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--produktiv-json") opts.produktivJson = nextVal(i++, a);
    else if (a.startsWith("--produktiv-json=")) opts.produktivJson = a.slice(17);
    else if (a === "--ziel-sha") opts.zielSha = nextVal(i++, a);
    else if (a.startsWith("--ziel-sha=")) opts.zielSha = a.slice(11);
    else if (a === "--live-image") opts.liveImage = nextVal(i++, a);
    else if (a.startsWith("--live-image=")) opts.liveImage = a.slice(13);
    else if (a === "--live-digest") opts.liveDigest = nextVal(i++, a);
    else if (a.startsWith("--live-digest=")) opts.liveDigest = a.slice(14);
    else if (a === "--live-rev") opts.liveRev = nextVal(i++, a);
    else if (a.startsWith("--live-rev=")) opts.liveRev = a.slice(11);
    else if (a === "--website-dist-sha256") opts.websiteDistSha256 = nextVal(i++, a);
    else if (a.startsWith("--website-dist-sha256=")) opts.websiteDistSha256 = a.slice(22);
    else if (a === "--website-soll-sha256") opts.websiteSollSha256 = nextVal(i++, a);
    else if (a.startsWith("--website-soll-sha256=")) opts.websiteSollSha256 = a.slice(22);
    else if (a === "--schalter-json") opts.schalterJson = nextVal(i++, a);
    else if (a.startsWith("--schalter-json=")) opts.schalterJson = a.slice(16);
    else if (a === "--ui-beleg") opts.uiBeleg = nextVal(i++, a);
    else if (a.startsWith("--ui-beleg=")) opts.uiBeleg = a.slice(11);
    else if (a === "--json") opts.json = true;
    else if (a === "--streng") opts.streng = true;
    else throw new Error(`Unbekanntes Argument: ${a}`);
  }
  return opts;
}

function liesJson(pfad) {
  const abs = resolve(pfad);
  if (!existsSync(abs)) throw new Error(`Datei nicht gefunden: ${abs}`);
  return JSON.parse(readFileSync(abs, "utf8"));
}

function textOderOffen(val) {
  if (typeof val === "boolean") return String(val);
  if (typeof val === "number" && Number.isFinite(val)) return String(val);
  if (typeof val === "string" && val.trim() !== "") return val.trim();
  return OFFEN;
}

function shaKurz(val) {
  if (typeof val !== "string" || !val.trim()) return OFFEN;
  const s = val.trim();
  if (DIGEST_RE.test(s)) return s;
  if (SHA_RE.test(s) || HEX64_RE.test(s)) return s;
  return OFFEN;
}

function shaGleich(a, b) {
  if (a === OFFEN || b === OFFEN) return null;
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  return la === lb || la.startsWith(lb) || lb.startsWith(la);
}

function erlaubteSchalter() {
  const p = resolve("docs/acc45/RELEASE-SCHALTER.json");
  if (!existsSync(p)) return new Set();
  const daten = JSON.parse(readFileSync(p, "utf8"));
  const vars = daten && daten.variablen && typeof daten.variablen === "object" ? daten.variablen : {};
  const set = new Set();
  for (const [name, meta] of Object.entries(vars)) {
    if (meta && meta.klasse !== "konfiguration" && !GEHEIM_MUSTER.test(name)) set.add(name);
  }
  return set;
}

function buchungsGateOffen(produktiv) {
  const web = produktiv && produktiv.website && typeof produktiv.website === "object" ? produktiv.website : {};
  const app = produktiv && produktiv.app && typeof produktiv.app === "object" ? produktiv.app : {};
  const offen = (obj, feld) => Object.hasOwn(obj, feld) && obj[feld] !== false;
  return offen(web, "buchung_aktiv")
    || offen(web, "buchungAktiv")
    || offen(app, "buchung_aktiv")
    || offen(app, "buchungAktiv")
    || offen(app, "selbstbuchung_freigegeben");
}

function schalterZusammenfassung(produktiv, schalterDatei) {
  const teile = [];
  const web = produktiv && produktiv.website && typeof produktiv.website === "object" ? produktiv.website : {};
  const app = produktiv && produktiv.app && typeof produktiv.app === "object" ? produktiv.app : {};
  if (Object.hasOwn(web, "buchung_aktiv")) teile.push(`buchung_aktiv=${typeof web.buchung_aktiv === "boolean" ? web.buchung_aktiv : "ungueltig"}`);
  if (Object.hasOwn(web, "buchungAktiv") && web.buchungAktiv !== false) teile.push(`buchungAktiv=${typeof web.buchungAktiv === "boolean" ? web.buchungAktiv : "ungueltig"}`);
  if (Object.hasOwn(app, "buchung_aktiv") && app.buchung_aktiv !== false) teile.push(`app.buchung_aktiv=${typeof app.buchung_aktiv === "boolean" ? app.buchung_aktiv : "ungueltig"}`);
  if (Object.hasOwn(app, "buchungAktiv") && app.buchungAktiv !== false) teile.push(`app.buchungAktiv=${typeof app.buchungAktiv === "boolean" ? app.buchungAktiv : "ungueltig"}`);
  if (Object.hasOwn(app, "selbstbuchung_freigegeben") && app.selbstbuchung_freigegeben !== false) {
    teile.push(`app.selbstbuchung_freigegeben=${typeof app.selbstbuchung_freigegeben === "boolean" ? app.selbstbuchung_freigegeben : "ungueltig"}`);
  }
  if (typeof app.preisversion_default === "string" && app.preisversion_default.trim()) {
    teile.push(`preisversion_default=${app.preisversion_default.trim()}`);
  }
  if (Array.isArray(app.pakete_buchbar_z5)) {
    teile.push(`z5=${app.pakete_buchbar_z5.length}`);
  }
  if (schalterDatei) {
    const erlaubt = erlaubteSchalter();
    const raw = liesJson(schalterDatei);
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (GEHEIM_MUSTER.test(k)) continue;
        if (erlaubt.size > 0 && !erlaubt.has(k)) continue;
        if (typeof v === "boolean" || v === "true" || v === "false" || v === "an" || v === "aus" || v === "vorschau" || v === "angebot" || v === "pflicht" || v === "suche") {
          teile.push(`${k}=${String(v)}`);
        }
      }
    }
  }
  return teile.length ? teile.join(", ") : OFFEN;
}

function manifestDateiHash() {
  const p = resolve("website/DIST-SHA256");
  if (!existsSync(p)) return OFFEN;
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

function uiBelegWert(produktiv, override) {
  if (typeof override === "string" && override.trim()) return override.trim();
  const teile = [];
  const app = produktiv && produktiv.app && typeof produktiv.app === "object" ? produktiv.app : {};
  const web = produktiv && produktiv.website && typeof produktiv.website === "object" ? produktiv.website : {};
  if (typeof app.live_check_crystal15 === "string" && app.live_check_crystal15.trim()) {
    teile.push(`app:${app.live_check_crystal15.trim()}`);
  } else if (typeof app.live_check_w32 === "string" && app.live_check_w32.trim()) {
    teile.push(`app:${app.live_check_w32.trim()}`);
  }
  if (typeof web.live_check_desktop_mobil === "string" && web.live_check_desktop_mobil.trim()) {
    teile.push(`web:${web.live_check_desktop_mobil.trim()}`);
  }
  return teile.length ? teile.join(" | ") : OFFEN;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`FEHLER: ${e.message}`);
    process.exit(2);
  }

  let produktiv = null;
  if (opts.produktivJson) {
    try {
      produktiv = liesJson(opts.produktivJson);
    } catch (e) {
      console.error(`FEHLER: ${e.message}`);
      process.exit(2);
    }
  }

  const app = produktiv && produktiv.app && typeof produktiv.app === "object" ? produktiv.app : {};
  const web = produktiv && produktiv.website && typeof produktiv.website === "object" ? produktiv.website : {};

  const zielSha = shaKurz(opts.zielSha);
  const liveRev = shaKurz(opts.liveRev ?? app.revision);
  const liveImage = textOderOffen(opts.liveImage ?? app.image);
  const liveDigest = shaKurz(opts.liveDigest ?? app.digest);
  const webLiveSha = shaKurz(opts.websiteDistSha256 ?? web.dist_sha256);
  const webSollSha = shaKurz(opts.websiteSollSha256);
  const webManifestDateiSha = manifestDateiHash();
  let schalter;
  try {
    schalter = schalterZusammenfassung(produktiv, opts.schalterJson);
  } catch (e) {
    console.error(`FEHLER: ${e.message}`);
    process.exit(2);
  }
  const uiBeleg = uiBelegWert(produktiv, opts.uiBeleg);
  const gemessenAm = textOderOffen(produktiv && produktiv.gemessen_am);

  const appMatch = shaGleich(zielSha, liveRev);
  const webMatch = shaGleich(webLiveSha, webSollSha);
  const appStatus = appMatch === true ? "OK" : appMatch === false ? "ABWEICHUNG" : OFFEN;
  const webStatus = webMatch === true ? "OK" : webMatch === false ? "ABWEICHUNG" : OFFEN;
  const digestStatus = liveDigest !== OFFEN && DIGEST_RE.test(liveDigest) ? "BELEGT" : OFFEN;
  const imageStatus = liveImage !== OFFEN ? "BELEGT" : OFFEN;
  const schalterStatus = buchungsGateOffen(produktiv) ? "ABWEICHUNG" : (schalter !== OFFEN ? "BELEGT" : OFFEN);
  const uiStatus = uiBeleg !== OFFEN ? "BELEGT" : OFFEN;

  const zeilen = [
    { spalte: "Messzeitpunkt", soll: "frische Messung", ist: gemessenAm, status: gemessenAm !== OFFEN ? "BELEGT" : OFFEN },
    { spalte: "Ziel-Commit vs. App-Revision", soll: zielSha, ist: liveRev, status: appStatus },
    { spalte: "Live-Image", soll: OFFEN, ist: liveImage, status: imageStatus },
    { spalte: "Live-Digest", soll: OFFEN, ist: liveDigest, status: digestStatus },
    { spalte: "Website DIST-SHA256", soll: webSollSha, ist: webLiveSha, status: webStatus },
    { spalte: "Repo website/DIST-SHA256 (Manifest-Datei)", soll: "Hinweis", ist: webManifestDateiSha, status: webManifestDateiSha !== OFFEN ? "INFO" : OFFEN },
    { spalte: "Schalter & Tarifstand", soll: "buchung_aktiv=false, 2026-12-19", ist: schalter, status: schalterStatus },
    { spalte: "UI-Beleg", soll: "HTTP + Screenshots", ist: uiBeleg, status: uiStatus },
  ];

  const hatAbweichung = zeilen.some((z) => z.status === "ABWEICHUNG");
  const hatOffen = zeilen.some((z) => z.status === OFFEN);

  if (opts.json) {
    console.log(JSON.stringify({
      ok: !hatAbweichung && (!opts.streng || !hatOffen),
      abweichungen: zeilen.filter((z) => z.status === "ABWEICHUNG").length,
      offen: zeilen.filter((z) => z.status === OFFEN).length,
      zeilen,
    }, null, 2));
  } else {
    const md = [
      "| spalte | soll | ist | status |",
      "|---|---|---|---|",
      ...zeilen.map((z) => `| ${z.spalte} | ${String(z.soll).replace(/\|/g, "/")} | ${String(z.ist).replace(/\|/g, "/")} | ${z.status} |`),
      "",
      `Zusammenfassung: ${hatAbweichung ? "ABWEICHUNG" : hatOffen ? OFFEN : "OK"} (offen=${zeilen.filter((z) => z.status === OFFEN).length}, abweichung=${zeilen.filter((z) => z.status === "ABWEICHUNG").length}).`,
    ];
    console.log(md.join("\n"));
  }

  if (hatAbweichung || (opts.streng && hatOffen)) process.exit(1);
  process.exit(0);
}

main();
