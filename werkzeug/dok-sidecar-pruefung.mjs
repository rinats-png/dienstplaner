/* ==========================================================================
   DOKUMENT-SIDECAR-PRÜFUNG (F7B / 58, FEHL-02-B) — zero-dependency CLI & Modul

   Prüft drei Sicherheitsinvarianten ohne laufenden Daemon und ohne Netz:
     1. Statische Isolationsprüfung einer Docker-Compose-Datei für den lokalen
        Dokument-Sidecar (Vorgabe: `deploy/compose.dok-lokal.yml`; fehlt sie
        noch im Branch, wird dies sauber als „uebersprungen“ gemeldet).
        Invarianten:
          - jedes Netz mit `internal: true` (nicht `external: true`), jeder
            Service an einem internen Netz (oder `network_mode: none`),
            kein `network_mode: host`, kein `pid: host`, kein `ipc: host`
          - `read_only: true`
          - `cap_drop: [ALL]`
          - keine Host-`ports:` (auch keine Long-Syntax mit `published:`)
          - kein `privileged: true`
          - kein Host-Docker-Socket (`docker.sock`)
          - Speicher- und CPU-Grenzen (`deploy.resources.limits.{memory,cpus}`
            oder `mem_limit` + `cpus`)
          - Image-Pinning per `@sha256:<64 hex>` oder `@${...DIGEST...:?...}`
     2. Lokale Ablehnung des standardisierten EICAR-Prüfmusters über den
        ClamAV-Adapter (`pipeline.mjs`) und `scanAusfuehrenMitBefund`
        (`scan.mjs`) — fail-closed, ohne Scanner-Rohtext-Leaks.
        Das Prüfmuster wird ausschließlich dynamisch aus Kurzfragmenten
        zusammengesetzt, damit keine AV-Scanner auf Host/GitHub anschlagen.
     3. Statische Fail-Closed-Prüfung von `ALTPLAN_UPLOAD_AN` in
        `server/funktionen/altplan-upload.mjs` (kompatibel vor #219 mit
        `export const ALTPLAN_UPLOAD_AN = false;` und nach #219 mit
        `altplanUploadFreigegeben()` gegen `server/lib/betreiber-freigaben.mjs`
        bzw. `server/lib/betreiber-freigaben-leser.mjs`
        mit `default: false`, `typ: "boolean"`, `env: "CENTRIC_ALTPLAN_UPLOAD_AN"`
        und Not-Aus `CENTRIC_BETREIBER_FREIGABEN_NOTAUS`).

   Aufruf: node werkzeug/dok-sidecar-pruefung.mjs [--compose <pfad>] [--overlay] [--json]
   Exit:   0  alle geprüften Invarianten erfüllt (Compose darf fehlen → übersprungen)
           1  mindestens eine Sicherheitsinvariante verletzt
           2  ungültiger Aufruf oder nicht lesbare Compose-Datei
   ========================================================================== */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { erzeugeClamAvScannerAdapter } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { scanAusfuehrenMitBefund, SCAN_CODES } from "../server/lib/intelligence/upload/scan.mjs";

const WERKZEUG_VERZEICHNIS = path.dirname(fileURLToPath(import.meta.url));
export const REPO_WURZEL = path.resolve(WERKZEUG_VERZEICHNIS, "..");
export const STANDARD_COMPOSE_PFAD = "deploy/compose.dok-lokal.yml";
export const STANDARD_ALTPLAN_UPLOAD_PFAD = "server/funktionen/altplan-upload.mjs";
export const STANDARD_BETREIBER_FREIGABEN_PFAD = "server/lib/betreiber-freigaben.mjs";
export const STANDARD_BETREIBER_FREIGABEN_LESER_PFAD = "server/lib/betreiber-freigaben-leser.mjs";

export const EICAR_SHA256 = "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f";

/* Dynamisch zusammengesetzt (68 ASCII-Bytes), nie als Rohliteral im Repository. */
const PRUEFMUSTER_FRAGMENTE = Object.freeze([
  "X5O!", "P%@A", "P[4\\", "PZX5", "4(P^", ")7CC", ")7}$",
  "EI", "CAR-", "STAN", "DARD", "-ANT", "IVIR", "US-T", "EST-", "FILE", "!$H+", "H*",
]);

export const INVARIANTE_CODES = Object.freeze({
  COMPOSE_UNGUELTIG: "COMPOSE_UNGUELTIG",
  COMPOSE_KEINE_SERVICES: "COMPOSE_KEINE_SERVICES",
  NETZWERK_FEHLT: "NETZWERK_FEHLT",
  NETZWERK_NICHT_INTERN: "NETZWERK_NICHT_INTERN",
  SERVICE_NETZWERK_FEHLT: "SERVICE_NETZWERK_FEHLT",
  NETWORK_MODE_UNZULAESSIG: "NETWORK_MODE_UNZULAESSIG",
  PID_MODE_HOST: "PID_MODE_HOST",
  IPC_MODE_HOST: "IPC_MODE_HOST",
  READ_ONLY_FEHLT: "READ_ONLY_FEHLT",
  CAP_DROP_ALL_FEHLT: "CAP_DROP_ALL_FEHLT",
  HOST_PORTS_VERBOTEN: "HOST_PORTS_VERBOTEN",
  PRIVILEGED_VERBOTEN: "PRIVILEGED_VERBOTEN",
  DOCKER_SOCK_VERBOTEN: "DOCKER_SOCK_VERBOTEN",
  SPEICHER_LIMIT_FEHLT: "SPEICHER_LIMIT_FEHLT",
  CPU_LIMIT_FEHLT: "CPU_LIMIT_FEHLT",
  IMAGE_NICHT_GEPINNT: "IMAGE_NICHT_GEPINNT",
  ALTPLAN_UPLOAD_AKTIVIERT: "ALTPLAN_UPLOAD_AKTIVIERT",
});

export const OVERLAY_APP_SERVICES = Object.freeze(["centric-dp-web"]);
export const OVERLAY_EXTERNE_NETZE = Object.freeze(["proxy"]);
const OVERLAY_APP_SERVICE_SET = new Set(OVERLAY_APP_SERVICES);
const OVERLAY_EXTERN_NETZ_SET = new Set(OVERLAY_EXTERNE_NETZE);

const IMAGE_DIGEST_MUSTER = /^[^\s@]+@sha256:[0-9a-f]{64}$/i;
const IMAGE_ENV_DIGEST_MUSTER = /^[^\s@]+@\$\{[A-Z0-9_]*DIGEST[A-Z0-9_]*:\?[^}]+\}$/;
const SPEICHER_MUSTER = /^(\d+(?:\.\d+)?)\s*(b|k|kb|m|mb|g|gb)?$/i;
const SCHLUESSEL_WERT_MUSTER = /^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+):(?:\s+(.*))?$/;

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const eigen = (o, k) => (istObjekt(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Liefert eine frische Kopie des 68-Byte-Standard-Prüfmusters (nur im Speicher). */
export function erzeugeEicarTestPuffer() {
  return Buffer.from(PRUEFMUSTER_FRAGMENTE.join(""), "ascii");
}

function kommentarAbschneiden(zeile) {
  let inEinzeln = false;
  let inDoppelt = false;
  for (let i = 0; i < zeile.length; i += 1) {
    const c = zeile[i];
    if (inEinzeln) {
      if (c === "'") {
        if (zeile[i + 1] === "'") { i += 1; continue; }
        inEinzeln = false;
      }
      continue;
    }
    if (inDoppelt) {
      if (c === "\\") { i += 1; continue; }
      if (c === '"') inDoppelt = false;
      continue;
    }
    if (c === "'") { inEinzeln = true; continue; }
    if (c === '"') { inDoppelt = true; continue; }
    if (c === "#" && (i === 0 || zeile[i - 1] === " " || zeile[i - 1] === "\t")) {
      return zeile.slice(0, i);
    }
  }
  return zeile;
}

function quoteEntfernen(text) {
  const t = text.trim();
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\(["\\])/g, "$1");
  }
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  return t;
}

function trenneAufKomma(inhalt) {
  const teile = [];
  let aktuell = "";
  let inEinzeln = false;
  let inDoppelt = false;
  let tiefe = 0;
  for (let i = 0; i < inhalt.length; i += 1) {
    const c = inhalt[i];
    if (inEinzeln) {
      aktuell += c;
      if (c === "'") {
        if (inhalt[i + 1] === "'") { aktuell += inhalt[i + 1]; i += 1; }
        else inEinzeln = false;
      }
      continue;
    }
    if (inDoppelt) {
      aktuell += c;
      if (c === "\\") {
        if (i + 1 < inhalt.length) { aktuell += inhalt[i + 1]; i += 1; }
      } else if (c === '"') {
        inDoppelt = false;
      }
      continue;
    }
    if (c === "'") { inEinzeln = true; aktuell += c; continue; }
    if (c === '"') { inDoppelt = true; aktuell += c; continue; }
    if (c === "[" || c === "{") { tiefe += 1; aktuell += c; continue; }
    if (c === "]" || c === "}") { tiefe = Math.max(0, tiefe - 1); aktuell += c; continue; }
    if (c === "," && tiefe === 0) {
      if (aktuell.trim()) teile.push(aktuell.trim());
      aktuell = "";
      continue;
    }
    aktuell += c;
  }
  if (aktuell.trim()) teile.push(aktuell.trim());
  return teile;
}

function parseSkalar(roh) {
  const t = String(roh ?? "").trim();
  if (t === "" || t === "null" || t === "~") return null;
  if (t.startsWith("[") && t.endsWith("]")) {
    const inner = t.slice(1, -1).trim();
    return inner ? trenneAufKomma(inner).map(parseSkalar) : [];
  }
  if (t.startsWith("{") && t.endsWith("}")) {
    const inner = t.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    for (const eintrag of trenneAufKomma(inner)) {
      const m = SCHLUESSEL_WERT_MUSTER.exec(eintrag);
      if (!m) throw new Error("Ungültiger Inline-Eintrag.");
      obj[quoteEntfernen(m[1])] = m[2] === undefined ? null : parseSkalar(m[2]);
    }
    return obj;
  }
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return quoteEntfernen(t);
  }
  if (t === "true" || t === "TRUE" || t === "True") return true;
  if (t === "false" || t === "FALSE" || t === "False") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function parseSchluesselZeile(text) {
  let inEinzeln = false;
  let inDoppelt = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inEinzeln) {
      if (c === "'") {
        if (text[i + 1] === "'") { i += 1; continue; }
        inEinzeln = false;
      }
      continue;
    }
    if (inDoppelt) {
      if (c === "\\") { i += 1; continue; }
      if (c === '"') inDoppelt = false;
      continue;
    }
    if (c === "'") { inEinzeln = true; continue; }
    if (c === '"') { inDoppelt = true; continue; }
    if (c === ":" && (i === text.length - 1 || text[i + 1] === " ")) {
      const schluessel = quoteEntfernen(text.slice(0, i));
      const rest = text.slice(i + 1).trim();
      if (!schluessel) return null;
      return { schluessel, rest };
    }
  }
  return null;
}

function parseYamlTeilmenge(yamlText) {
  const norm = String(yamlText ?? "").replace(/\r\n?/g, "\n");
  const roheZeilen = norm.split("\n");
  /** @type {{ indent: number, text: string }[]} */
  const zeilen = [];
  const bereinigt = [];

  for (const r of roheZeilen) {
    const ohneKommentar = kommentarAbschneiden(r);
    if (!ohneKommentar.trim()) continue;
    if (/^\t/.test(ohneKommentar) || /^ +\t/.test(ohneKommentar)) {
      throw new Error("Tabulator-Einrückung in YAML ist unzulässig.");
    }
    if (ohneKommentar.trim() === "---" || ohneKommentar.trim() === "...") continue;
    const indent = ohneKommentar.length - ohneKommentar.trimStart().length;
    const text = ohneKommentar.trim();
    zeilen.push({ indent, text });
    bereinigt.push(ohneKommentar);
  }

  if (zeilen.length === 0) return { doc: null, bereinigtText: "" };

  const state = { idx: 0 };

  function parseBlock(minIndent) {
    if (state.idx >= zeilen.length) return null;
    const aktuell = zeilen[state.idx];
    if (aktuell.indent < minIndent) return null;
    if (aktuell.text === "-" || aktuell.text.startsWith("- ")) {
      return parseListe(aktuell.indent);
    }
    return parseMapping(aktuell.indent);
  }

  function parseListe(listIndent) {
    const erg = [];
    while (state.idx < zeilen.length) {
      const z = zeilen[state.idx];
      if (z.indent < listIndent) break;
      if (z.indent > listIndent) throw new Error("Unerwartete Einrückung in Liste.");
      if (!(z.text === "-" || z.text.startsWith("- "))) break;
      const inhalt = z.text === "-" ? "" : z.text.slice(2).trim();
      state.idx += 1;
      if (!inhalt) {
        const naechste = zeilen[state.idx];
        erg.push(naechste && naechste.indent > listIndent ? parseBlock(naechste.indent) : null);
        continue;
      }
      const kv = parseSchluesselZeile(inhalt);
      if (kv) {
        const eintrag = {};
        if (kv.rest) {
          eintrag[kv.schluessel] = parseSkalar(kv.rest);
        } else {
          const naechste = zeilen[state.idx];
          eintrag[kv.schluessel] = naechste && naechste.indent > listIndent ? parseBlock(naechste.indent) : null;
        }
        if (state.idx < zeilen.length && zeilen[state.idx].indent > listIndent) {
          const restObj = parseMapping(zeilen[state.idx].indent);
          Object.assign(eintrag, restObj);
        }
        erg.push(eintrag);
        continue;
      }
      erg.push(parseSkalar(inhalt));
    }
    return erg;
  }

  function parseMapping(mapIndent) {
    const obj = {};
    while (state.idx < zeilen.length) {
      const z = zeilen[state.idx];
      if (z.indent < mapIndent) break;
      if (z.indent > mapIndent) throw new Error("Unerwartete Einrückung in Mapping.");
      if (z.text === "-" || z.text.startsWith("- ")) break;
      const kv = parseSchluesselZeile(z.text);
      if (!kv) throw new Error("Ungültige Mapping-Zeile.");
      state.idx += 1;
      if (kv.rest) {
        obj[kv.schluessel] = parseSkalar(kv.rest);
      } else {
        const naechste = zeilen[state.idx];
        obj[kv.schluessel] = naechste && naechste.indent > mapIndent ? parseBlock(naechste.indent) : null;
      }
    }
    return obj;
  }

  const doc = parseBlock(zeilen[0].indent);
  if (state.idx < zeilen.length) throw new Error("Nicht verarbeitete Zeilen in YAML.");
  return { doc, bereinigtText: bereinigt.join("\n") };
}

function speicherLimitGueltig(wert) {
  if (typeof wert === "number") return Number.isFinite(wert) && wert > 0;
  if (typeof wert !== "string") return false;
  const m = SPEICHER_MUSTER.exec(wert.trim());
  return !!m && Number(m[1]) > 0;
}

function cpuLimitGueltig(wert) {
  if (typeof wert === "number") return Number.isFinite(wert) && wert > 0;
  if (typeof wert !== "string") return false;
  const t = wert.trim();
  if (!/^\d+(?:\.\d+)?$/.test(t)) return false;
  const n = Number(t);
  return Number.isFinite(n) && n > 0;
}

function imageIstGepinnt(image) {
  if (typeof image !== "string") return false;
  const t = image.trim();
  return IMAGE_DIGEST_MUSTER.test(t) || IMAGE_ENV_DIGEST_MUSTER.test(t);
}

function serviceNetzwerkNamen(service) {
  const nw = eigen(service, "networks");
  if (Array.isArray(nw)) return nw.map((x) => String(x ?? "").trim()).filter(Boolean);
  if (istObjekt(nw)) return Object.keys(nw).filter(Boolean);
  return [];
}

function enthaeltDockerSock(wert) {
  if (typeof wert === "string") return /docker\.sock/i.test(wert);
  if (Array.isArray(wert)) return wert.some(enthaeltDockerSock);
  if (istObjekt(wert)) return Object.values(wert).some(enthaeltDockerSock);
  return false;
}

function hatHostPorts(service) {
  const ports = eigen(service, "ports");
  if (ports === undefined || ports === null) return false;
  if (Array.isArray(ports)) return ports.length > 0;
  return true;
}

function capDropHatAll(service) {
  const capDrop = eigen(service, "cap_drop");
  if (!Array.isArray(capDrop)) return false;
  return capDrop.some((c) => typeof c === "string" && c.trim() === "ALL");
}

const UPLOAD_TOR_ENV_NAMEN = Object.freeze([
  "ALTPLAN_UPLOAD_AN",
  "CENTRIC_ALTPLAN_UPLOAD_AN",
  "CENTRIC_ALTPLAN_UPLOAD_LOKAL",
]);
const UPLOAD_TOR_ENV_LISTE_MUSTER = new RegExp(`^(?:${UPLOAD_TOR_ENV_NAMEN.join("|")})(?:\\s*=\\s*(.*))?$`);

const ALTPLAN_STATISCH_FALSE_MUSTER = /^\s*export\s+const\s+ALTPLAN_UPLOAD_AN\s*=\s*false\s*;\s*$/m;
const ALTPLAN_DYNAMISCH_MUSTER = /^\s*export\s+const\s+ALTPLAN_UPLOAD_AN\s*=\s*altplanUploadFreigegeben\(\s*\)\s*;\s*$/m;
const ALTPLAN_FREIGABE_FN_KEY_MUSTER = /^\s*export\s+const\s+altplanUploadFreigegeben\s*=\s*\(\s*\)\s*=>\s*istFreigegeben\(\s*ALTPLAN_UPLOAD_AN_KEY\s*\)\s*===\s*true\s*;\s*$/m;
const ALTPLAN_FREIGABE_FN_LITERAL_MUSTER = /^\s*export\s+const\s+altplanUploadFreigegeben\s*=\s*\(\s*\)\s*=>\s*istFreigegeben\(\s*(["'])ALTPLAN_UPLOAD_AN\1\s*\)\s*===\s*true\s*;\s*$/m;
const ALTPLAN_KEY_MUSTER = /^\s*export\s+const\s+ALTPLAN_UPLOAD_AN_KEY\s*=\s*(["'])ALTPLAN_UPLOAD_AN\1\s*;\s*$/m;
const ALTPLAN_IMPORT_MUSTER = /\bimport\s*\{([^}]*)\}\s*from\s*(["'])(\.\.\/lib\/betreiber-freigaben(?:-leser)?\.mjs)\2\s*;/g;
const ALTPLAN_DIREKT_ENV_MUSTER = /\bprocess\.env\s*(?:\.\s*CENTRIC_ALTPLAN_UPLOAD_AN\b|\[\s*(["'])CENTRIC_ALTPLAN_UPLOAD_AN\1\s*\])/;
const FREIGABEN_EXPORT_MUSTER = /\bexport\s+(?:function\s+istFreigegeben\s*\(|const\s+istFreigegeben\s*=)/;
const FREIGABEN_NOTAUS_MUSTER = /\bexport\s+const\s+FREIGABEN_NOTAUS_ENV\s*=\s*(["'])CENTRIC_BETREIBER_FREIGABEN_NOTAUS\1\s*;/;
const FREIGABEN_REEXPORT_LESER_MUSTER = /\bimport\s*\{([^}]*)\}\s*from\s*(["'])\.\/betreiber-freigaben-leser\.mjs\2\s*;[\s\S]*?\bexport\s*\{([^}]*)\}\s*;/;
const FREIGABEN_ALTPLAN_BLOCK_MUSTER = /\bALTPLAN_UPLOAD_AN\s*:\s*(?:eintragDefinieren\s*\(\s*)?\{([^}]*)\}/;

function hatAktiviertesAltplanUpload(service) {
  const env = eigen(service, "environment");
  if (istObjekt(env)) {
    for (const schluessel of UPLOAD_TOR_ENV_NAMEN) {
      if (!Object.hasOwn(env, schluessel)) continue;
      const wert = env[schluessel];
      if (!(wert === false || (typeof wert === "string" && wert.trim().toLowerCase() === "false"))) {
        return true;
      }
    }
    return false;
  }
  if (Array.isArray(env)) {
    for (const eintrag of env) {
      if (typeof eintrag !== "string") continue;
      const m = UPLOAD_TOR_ENV_LISTE_MUSTER.exec(eintrag.trim());
      if (!m) continue;
      if (m[1] === undefined) return true;
      if (quoteEntfernen(m[1]).trim().toLowerCase() !== "false") return true;
    }
  }
  return false;
}

function istFreigegebenImportQuellen(quelltext) {
  const quellen = [];
  ALTPLAN_IMPORT_MUSTER.lastIndex = 0;
  let treffer;
  while ((treffer = ALTPLAN_IMPORT_MUSTER.exec(quelltext)) !== null) {
    const namen = treffer[1].split(",").map((s) => s.trim()).filter(Boolean);
    if (namen.includes("istFreigegeben") && !quellen.includes(treffer[3])) {
      quellen.push(treffer[3]);
    }
  }
  return quellen;
}

function importiertIstFreigegebenUnaliased(quelltext) {
  return istFreigegebenImportQuellen(quelltext).length === 1;
}

function reexportiertLeserUnveraendert(quelltext) {
  const treffer = FREIGABEN_REEXPORT_LESER_MUSTER.exec(quelltext);
  if (!treffer) return false;
  const importNamen = treffer[1].split(",").map((s) => s.trim()).filter(Boolean);
  const exportNamen = treffer[3].split(",").map((s) => s.trim()).filter(Boolean);
  return importNamen.includes("istFreigegeben")
    && importNamen.includes("FREIGABEN_NOTAUS_ENV")
    && exportNamen.includes("istFreigegeben")
    && exportNamen.includes("FREIGABEN_NOTAUS_ENV");
}

/**
 * Prüft statisch, dass `ALTPLAN_UPLOAD_AN` fail-closed `false` bleibt —
 * sowohl vor #219 (`export const ALTPLAN_UPLOAD_AN = false;`) als auch
 * nach #219 (`altplanUploadFreigegeben()` gegen `betreiber-freigaben.mjs`).
 */
export function pruefeAltplanUploadSchalterQuelle(altplanQuelle, freigabenQuelle = null) {
  const fail = (meldung, modus = "unbekannt") => Object.freeze({
    ok: false,
    modus,
    code: INVARIANTE_CODES.ALTPLAN_UPLOAD_AKTIVIERT,
    meldung,
  });

  if (typeof altplanQuelle !== "string" || !altplanQuelle.trim()) {
    return fail("Quelltext von server/funktionen/altplan-upload.mjs fehlt oder ist leer.");
  }
  if (ALTPLAN_DIREKT_ENV_MUSTER.test(altplanQuelle)) {
    return fail("ALTPLAN_UPLOAD_AN darf CENTRIC_ALTPLAN_UPLOAD_AN nicht direkt über process.env umgehen.");
  }

  const hatStatischFalse = ALTPLAN_STATISCH_FALSE_MUSTER.test(altplanQuelle);
  const hatDynamisch = ALTPLAN_DYNAMISCH_MUSTER.test(altplanQuelle);
  if (hatStatischFalse && !hatDynamisch) {
    return Object.freeze({
      ok: true,
      modus: "statisch_false",
      code: null,
      meldung: "ALTPLAN_UPLOAD_AN ist statisch auf false gesetzt.",
    });
  }
  if (hatDynamisch && !hatStatischFalse) {
    if (!importiertIstFreigegebenUnaliased(altplanQuelle)) {
      return fail("Dynamisches ALTPLAN_UPLOAD_AN muss istFreigegeben unverändert aus ../lib/betreiber-freigaben.mjs oder ../lib/betreiber-freigaben-leser.mjs importieren.", "betreiber_freigabe_dynamisch");
    }
    const hatFnMitKey = ALTPLAN_FREIGABE_FN_KEY_MUSTER.test(altplanQuelle);
    const hatFnMitLiteral = ALTPLAN_FREIGABE_FN_LITERAL_MUSTER.test(altplanQuelle);
    if (!hatFnMitLiteral && !(hatFnMitKey && ALTPLAN_KEY_MUSTER.test(altplanQuelle))) {
      return fail("altplanUploadFreigegeben() muss istFreigegeben(\"ALTPLAN_UPLOAD_AN\") === true strikt prüfen.", "betreiber_freigabe_dynamisch");
    }
    if (typeof freigabenQuelle !== "string" || !freigabenQuelle.trim()) {
      return fail("server/lib/betreiber-freigaben(-leser).mjs fehlt oder ist leer — dynamisches ALTPLAN_UPLOAD_AN nicht fail-closed bestätigt.", "betreiber_freigabe_dynamisch");
    }
    if (!FREIGABEN_EXPORT_MUSTER.test(freigabenQuelle) || !FREIGABEN_NOTAUS_MUSTER.test(freigabenQuelle)) {
      return fail("betreiber-freigaben(-leser).mjs muss istFreigegeben und FREIGABEN_NOTAUS_ENV (CENTRIC_BETREIBER_FREIGABEN_NOTAUS) exportieren.", "betreiber_freigabe_dynamisch");
    }
    const blockMatch = FREIGABEN_ALTPLAN_BLOCK_MUSTER.exec(freigabenQuelle);
    if (!blockMatch) {
      return fail("Katalogeintrag ALTPLAN_UPLOAD_AN fehlt in betreiber-freigaben(-leser).mjs.", "betreiber_freigabe_dynamisch");
    }
    const block = blockMatch[1];
    if (!/\benv\s*:\s*(["'])CENTRIC_ALTPLAN_UPLOAD_AN\1/.test(block)
      || !/\btyp\s*:\s*(["'])boolean\1/.test(block)
      || !/\bdefault\s*:\s*false\b/.test(block)) {
      return fail("ALTPLAN_UPLOAD_AN in betreiber-freigaben(-leser).mjs muss env=CENTRIC_ALTPLAN_UPLOAD_AN, typ=boolean und default=false behalten.", "betreiber_freigabe_dynamisch");
    }
    return Object.freeze({
      ok: true,
      modus: "betreiber_freigabe_dynamisch",
      code: null,
      meldung: "ALTPLAN_UPLOAD_AN nutzt altplanUploadFreigegeben() mit fail-closed default: false in betreiber-freigaben(-leser).mjs.",
    });
  }
  return fail("ALTPLAN_UPLOAD_AN entspricht weder statisch false noch dem fail-closed #219-Vertrag (altplanUploadFreigegeben()).");
}

function istOverlayAppStub(name, svc, overlayErlaubt, hatSidecarServices) {
  if (!overlayErlaubt || !hatSidecarServices) return false;
  if (!OVERLAY_APP_SERVICE_SET.has(name) || !istObjekt(svc)) return false;
  return eigen(svc, "image") === undefined && eigen(svc, "build") === undefined;
}

function istErlaubteExterneNetzRef(netName, cfg) {
  if (!OVERLAY_EXTERN_NETZ_SET.has(netName) || !istObjekt(cfg)) return false;
  return eigen(cfg, "external") === true && Object.keys(cfg).every((k) => k === "external");
}

/**
 * Prüft einen Docker-Compose-YAML-Text gegen alle Sicherheitsinvarianten
 * des isolierten Dokument-Sidecars (fail-closed).
 *
 * Im Overlay-Modus (Standard, deaktivierbar über `opts.overlay: false`,
 * explizit anwählbar über `opts.overlay: true` / `--overlay`) werden der
 * App-Stub `centric-dp-web` (ohne `image`/`build`, nur neben mindestens
 * einem Sidecar-Service) und die externe Netzreferenz `proxy` (`external: true`)
 * ausdrücklich erkannt, ohne irgendeine Prüfung auf Sidecar-Services
 * (`clamav`, `ocr-lokal`, sonstige Services) oder das interne Netz zu lockern.
 */
export function pruefeComposeYaml(yamlText, opts = {}) {
  const overlayExplizit = opts.overlay === true;
  const overlayErlaubt = opts.overlay !== false;
  const verletzungen = [];
  const hinweise = [];
  const add = (code, meldung, extra = {}) => verletzungen.push(Object.freeze({ code, meldung, ...extra }));
  const leer = () => Object.freeze({
    ok: false,
    verletzungen: Object.freeze(verletzungen),
    hinweise: Object.freeze(hinweise),
    services: Object.freeze([]),
    networks: Object.freeze([]),
    overlayStubs: Object.freeze([]),
    externeNetze: Object.freeze([]),
  });

  if (typeof yamlText !== "string" || !yamlText.trim()) {
    add(INVARIANTE_CODES.COMPOSE_UNGUELTIG, "Compose-Inhalt fehlt oder ist leer.");
    return leer();
  }

  let parsed;
  try {
    parsed = parseYamlTeilmenge(yamlText);
  } catch (err) {
    add(INVARIANTE_CODES.COMPOSE_UNGUELTIG, `Compose-YAML nicht lesbar: ${err instanceof Error ? err.message : "ungültig"}`);
    return leer();
  }

  const { doc, bereinigtText } = parsed;
  if (!istObjekt(doc)) {
    add(INVARIANTE_CODES.COMPOSE_UNGUELTIG, "Compose-Wurzel muss ein YAML-Mapping sein.");
    return leer();
  }

  const servicesObj = eigen(doc, "services");
  const serviceNamen = istObjekt(servicesObj) ? Object.keys(servicesObj) : [];
  const hatSidecarServices = serviceNamen.some((n) => !OVERLAY_APP_SERVICE_SET.has(n));
  if (serviceNamen.length === 0) {
    add(INVARIANTE_CODES.COMPOSE_KEINE_SERVICES, "Mindestens ein Sidecar-Service unter services: ist erforderlich.");
  }

  const overlayStubSet = new Set();
  for (const name of serviceNamen) {
    if (istOverlayAppStub(name, eigen(servicesObj, name), overlayErlaubt, hatSidecarServices)) {
      overlayStubSet.add(name);
    }
  }
  const hatOverlayAppStub = overlayStubSet.size > 0;

  const networksObj = eigen(doc, "networks");
  const networkNamen = istObjekt(networksObj) ? Object.keys(networksObj) : [];
  const interneNetze = new Set();
  const erkannteExterneNetze = new Set();
  if (networkNamen.length === 0) {
    add(INVARIANTE_CODES.NETZWERK_FEHLT, "Es muss mindestens ein internes Docker-Netz unter networks: definiert sein.");
  } else {
    for (const netName of networkNamen) {
      const cfg = eigen(networksObj, netName);
      if (istObjekt(cfg) && eigen(cfg, "internal") === true && eigen(cfg, "external") !== true) {
        interneNetze.add(netName);
      }
    }
    const erlaubtExterneRef = hatOverlayAppStub && (overlayExplizit || interneNetze.size > 0);
    for (const netName of networkNamen) {
      if (interneNetze.has(netName)) continue;
      const cfg = eigen(networksObj, netName);
      if (erlaubtExterneRef && istErlaubteExterneNetzRef(netName, cfg)) {
        erkannteExterneNetze.add(netName);
        hinweise.push(`Overlay-Netzreferenz "${netName}" (external: true) erkannt — Basis-Härtung wird über deploy/compose.yml geprüft.`);
        continue;
      }
      add(
        INVARIANTE_CODES.NETZWERK_NICHT_INTERN,
        `Netz "${netName}" muss internal: true setzen und darf nicht external: true sein.`,
        { network: netName },
      );
    }
  }

  let sockBereitsGemeldet = false;
  for (const name of serviceNamen) {
    const svc = eigen(servicesObj, name);
    if (!istObjekt(svc)) {
      add(INVARIANTE_CODES.COMPOSE_UNGUELTIG, `Service "${name}" ist kein gültiges Mapping.`, { service: name });
      continue;
    }

    const istStub = overlayStubSet.has(name);
    if (istStub) {
      hinweise.push(`Overlay-App-Stub "${name}" erkannt — Basis-Containerhärtung (image, read_only, cap_drop, Limits) wird über deploy/compose.yml geprüft.`);
    }

    if (hatAktiviertesAltplanUpload(svc)) {
      add(
        INVARIANTE_CODES.ALTPLAN_UPLOAD_AKTIVIERT,
        `Service "${name}" darf ${UPLOAD_TOR_ENV_NAMEN.join("/")} nicht aktivieren oder durchreichen (muss aus/false bleiben).`,
        { service: name },
      );
    }

    if (istStub) {
      if (eigen(svc, "read_only") !== undefined && eigen(svc, "read_only") !== true) {
        add(INVARIANTE_CODES.READ_ONLY_FEHLT, `Service "${name}" darf read_only im Overlay nicht deaktivieren.`, { service: name });
      }
      if (eigen(svc, "cap_drop") !== undefined && !capDropHatAll(svc)) {
        add(INVARIANTE_CODES.CAP_DROP_ALL_FEHLT, `Service "${name}" darf cap_drop: [ALL] im Overlay nicht abschwächen.`, { service: name });
      }
    } else {
      if (eigen(svc, "read_only") !== true) {
        add(INVARIANTE_CODES.READ_ONLY_FEHLT, `Service "${name}" muss read_only: true setzen.`, { service: name });
      }
      if (!capDropHatAll(svc)) {
        add(INVARIANTE_CODES.CAP_DROP_ALL_FEHLT, `Service "${name}" muss cap_drop: [ALL] setzen.`, { service: name });
      }
    }

    if (hatHostPorts(svc)) {
      add(INVARIANTE_CODES.HOST_PORTS_VERBOTEN, `Service "${name}" darf keine Host-ports veröffentlichen.`, { service: name });
    }
    const priv = eigen(svc, "privileged");
    if (priv !== undefined && priv !== false) {
      add(INVARIANTE_CODES.PRIVILEGED_VERBOTEN, `Service "${name}" darf nicht privileged sein.`, { service: name });
    }
    if (enthaeltDockerSock(eigen(svc, "volumes")) || enthaeltDockerSock(eigen(svc, "environment"))) {
      sockBereitsGemeldet = true;
      add(INVARIANTE_CODES.DOCKER_SOCK_VERBOTEN, `Service "${name}" darf den Host-Docker-Socket nicht einbinden.`, { service: name });
    }

    const networkMode = eigen(svc, "network_mode");
    if (networkMode !== undefined && networkMode !== null) {
      const modeStr = String(networkMode).trim().toLowerCase();
      if (modeStr !== "none") {
        add(
          INVARIANTE_CODES.NETWORK_MODE_UNZULAESSIG,
          `Service "${name}" nutzt unzulässigen network_mode "${modeStr}".`,
          { service: name },
        );
      }
    } else {
      const svcNetze = serviceNetzwerkNamen(svc);
      if (svcNetze.length === 0) {
        add(
          INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT,
          `Service "${name}" muss einem internen Netz (internal: true) zugeordnet sein.`,
          { service: name },
        );
      } else {
        let hatInternesServiceNetz = false;
        for (const n of svcNetze) {
          if (interneNetze.has(n)) {
            hatInternesServiceNetz = true;
            continue;
          }
          if (istStub && erkannteExterneNetze.has(n)) {
            continue;
          }
          add(
            INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT,
            `Service "${name}" nutzt Netz "${n}", das nicht als internal: true deklariert ist.`,
            { service: name, network: n },
          );
        }
        if (istStub && !hatInternesServiceNetz) {
          add(
            INVARIANTE_CODES.SERVICE_NETZWERK_FEHLT,
            `Overlay-App-Stub "${name}" muss mindestens einem internen Netz (internal: true) zugeordnet sein.`,
            { service: name },
          );
        }
      }
    }

    if (String(eigen(svc, "pid") ?? "").trim().toLowerCase() === "host") {
      add(INVARIANTE_CODES.PID_MODE_HOST, `Service "${name}" darf kein pid: host setzen.`, { service: name });
    }
    if (String(eigen(svc, "ipc") ?? "").trim().toLowerCase() === "host") {
      add(INVARIANTE_CODES.IPC_MODE_HOST, `Service "${name}" darf kein ipc: host setzen.`, { service: name });
    }

    if (!istStub) {
      const deploy = eigen(svc, "deploy");
      const resources = eigen(deploy, "resources");
      const limits = eigen(resources, "limits");
      const mem = eigen(limits, "memory") ?? eigen(svc, "mem_limit");
      const cpus = eigen(limits, "cpus") ?? eigen(svc, "cpus");
      if (!speicherLimitGueltig(mem)) {
        add(INVARIANTE_CODES.SPEICHER_LIMIT_FEHLT, `Service "${name}" benötigt ein positives Speicherlimit.`, { service: name });
      }
      if (!cpuLimitGueltig(cpus)) {
        add(INVARIANTE_CODES.CPU_LIMIT_FEHLT, `Service "${name}" benötigt ein positives CPU-Limit.`, { service: name });
      }

      if (!imageIstGepinnt(eigen(svc, "image"))) {
        add(
          INVARIANTE_CODES.IMAGE_NICHT_GEPINNT,
          `Service "${name}" muss per SHA-256-Digest (@sha256:... oder @\${...DIGEST...:?...}) gepinnt sein.`,
          { service: name },
        );
      }

      const secOpt = eigen(svc, "security_opt");
      if (!Array.isArray(secOpt) || !secOpt.some((x) => String(x).trim() === "no-new-privileges:true")) {
        hinweise.push(`Empfehlung für "${name}": security_opt: [no-new-privileges:true] setzen.`);
      }
      if (String(eigen(svc, "pull_policy") ?? "").trim() !== "never") {
        hinweise.push(`Empfehlung für "${name}": pull_policy: never setzen.`);
      }
      const hc = eigen(svc, "healthcheck");
      if (!istObjekt(hc) || eigen(hc, "disable") === true || !eigen(hc, "test")) {
        hinweise.push(`Empfehlung für "${name}": aktiven healthcheck mit test: definieren.`);
      }
      const prof = eigen(svc, "profiles");
      if (!Array.isArray(prof) || prof.length === 0) {
        hinweise.push(`Empfehlung für "${name}": Opt-in-Profil (z. B. profiles: [dok-lokal]) setzen.`);
      }
    }
  }

  if (!sockBereitsGemeldet && /docker\.sock/i.test(bereinigtText)) {
    add(INVARIANTE_CODES.DOCKER_SOCK_VERBOTEN, "Compose-Datei referenziert den Host-Docker-Socket (docker.sock).");
  }

  return Object.freeze({
    ok: verletzungen.length === 0,
    verletzungen: Object.freeze(verletzungen),
    hinweise: Object.freeze(hinweise),
    services: Object.freeze(serviceNamen),
    networks: Object.freeze(networkNamen),
    overlayStubs: Object.freeze([...overlayStubSet]),
    externeNetze: Object.freeze([...erkannteExterneNetze]),
  });
}

/**
 * Prüft eine Compose-Datei am angegebenen Pfad.
 * Fehlt die Datei (`ENOENT`), wird dies sauber als übersprungen gemeldet.
 */
export async function pruefeComposeDatei(pfad = path.join(REPO_WURZEL, STANDARD_COMPOSE_PFAD), opts = {}) {
  let inhalt;
  try {
    inhalt = await readFile(pfad, "utf8");
  } catch (err) {
    if (err && typeof err === "object" && err.code === "ENOENT") {
      return Object.freeze({
        vorhanden: false,
        uebersprungen: true,
        ok: true,
        status: "uebersprungen",
        pfad,
        verletzungen: Object.freeze([]),
        hinweise: Object.freeze(["Compose-Datei noch nicht vorhanden — Prüfung sauber übersprungen."]),
        services: Object.freeze([]),
        networks: Object.freeze([]),
        overlayStubs: Object.freeze([]),
        externeNetze: Object.freeze([]),
      });
    }
    return Object.freeze({
      vorhanden: false,
      uebersprungen: false,
      ok: false,
      status: "lesefehler",
      pfad,
      fehler: err instanceof Error ? err.message : "Datei nicht lesbar.",
      verletzungen: Object.freeze([]),
      hinweise: Object.freeze([]),
      services: Object.freeze([]),
      networks: Object.freeze([]),
      overlayStubs: Object.freeze([]),
      externeNetze: Object.freeze([]),
    });
  }

  const erg = pruefeComposeYaml(inhalt, opts);
  return Object.freeze({
    vorhanden: true,
    uebersprungen: false,
    ok: erg.ok,
    status: erg.ok ? "ok" : "verletzt",
    pfad,
    verletzungen: erg.verletzungen,
    hinweise: erg.hinweise,
    services: erg.services,
    networks: erg.networks,
    overlayStubs: erg.overlayStubs,
    externeNetze: erg.externeNetze,
  });
}

/**
 * Verifiziert die lokale Ablehnung des dynamisch erzeugten EICAR-Prüfmusters
 * über `erzeugeClamAvScannerAdapter` + `scanAusfuehrenMitBefund` ohne Daemon.
 */
export async function pruefeEicarAblehnungLokal(opts = {}) {
  const testBytes = erzeugeEicarTestPuffer();
  const pruefHash = sha256Hex(testBytes);
  const hashGueltig = pruefHash === EICAR_SHA256;

  const standardAusfuehren = async (_binaer, _args, runOpts) => {
    const eingabe = Buffer.isBuffer(runOpts && runOpts.input) ? runOpts.input : Buffer.alloc(0);
    if (eingabe.includes(testBytes)) {
      return { code: 1, stdout: "stream: Pruefsignatur FOUND\n", stderr: "INTERN_NICHT_AUSGEBEN" };
    }
    return { code: 0, stdout: "stream: OK\n", stderr: "" };
  };

  const ausfuehren = typeof opts.ausfuehren === "function" ? opts.ausfuehren : standardAusfuehren;
  const adapter = erzeugeClamAvScannerAdapter({ binaer: "clamdscan", ausfuehren });
  const unverbunden = erzeugeClamAvScannerAdapter();
  const fehlerAdapter = erzeugeClamAvScannerAdapter({
    binaer: "clamdscan",
    ausfuehren: async () => ({ code: 2, stdout: "", stderr: "FEHLER_ROHTEXT" }),
  });

  const befundTestmuster = await scanAusfuehrenMitBefund(adapter, testBytes);
  const befundSauber = await scanAusfuehrenMitBefund(adapter, Buffer.from("%PDF-1.4\n%%EOF\n", "latin1"));
  const befundUnverbunden = await scanAusfuehrenMitBefund(unverbunden, testBytes);
  const befundFehler = await scanAusfuehrenMitBefund(fehlerAdapter, testBytes);

  const serialisiert = JSON.stringify(befundTestmuster);
  const keinLeak = !serialisiert.includes("FOUND")
    && !serialisiert.includes("INTERN_NICHT_AUSGEBEN")
    && !serialisiert.includes(testBytes.toString("ascii"));

  const ok = hashGueltig
    && befundTestmuster.urteil === "befall"
    && befundTestmuster.code === SCAN_CODES.BEFALL
    && befundSauber.urteil === "sauber"
    && befundSauber.code === SCAN_CODES.SAUBER
    && befundUnverbunden.urteil === "fehler"
    && befundUnverbunden.code === SCAN_CODES.NICHT_KONFIGURIERT
    && befundFehler.urteil === "fehler"
    && befundFehler.code === SCAN_CODES.FEHLER
    && keinLeak;

  return Object.freeze({
    ok,
    sha256: pruefHash,
    hashGueltig,
    keinLeak,
    befallErkannt: befundTestmuster.urteil === "befall" && befundTestmuster.code === SCAN_CODES.BEFALL,
    sauberAkzeptiert: befundSauber.urteil === "sauber" && befundSauber.code === SCAN_CODES.SAUBER,
    failClosedUnverbunden: befundUnverbunden.code === SCAN_CODES.NICHT_KONFIGURIERT,
    failClosedFehler: befundFehler.code === SCAN_CODES.FEHLER,
  });
}

/** Strenges CLI-Argument-Parsing (fail-closed bei unbekannten Flags oder fehlendem Wert). */
export function argsAuswerten(argv = process.argv.slice(2)) {
  let composePfad = null;
  let json = false;
  let overlay = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--overlay") {
      overlay = true;
      continue;
    }
    if (arg === "--compose") {
      const wert = argv[i + 1];
      if (typeof wert !== "string" || !wert.trim() || wert.startsWith("-")) {
        return { ok: false, fehler: "Option --compose erfordert einen Dateipfad." };
      }
      composePfad = wert;
      i += 1;
      continue;
    }
    return { ok: false, fehler: `Unbekannte Option: ${arg}` };
  }
  return { ok: true, composePfad, json, overlay };
}

/**
 * Prüft `ALTPLAN_UPLOAD_AN` dateibasiert gegen `altplan-upload.mjs` und
 * (sofern #219 aktiv ist) gegen `betreiber-freigaben.mjs`.
 */
export async function pruefeAltplanUploadSchalter(opts = {}) {
  const pfad = typeof opts.altplanUploadPfad === "string" && opts.altplanUploadPfad.trim()
    ? path.resolve(opts.altplanUploadPfad)
    : path.join(REPO_WURZEL, STANDARD_ALTPLAN_UPLOAD_PFAD);
  const expliziterFreigabenPfad = typeof opts.betreiberFreigabenPfad === "string" && opts.betreiberFreigabenPfad.trim();
  const freigabenPfad = expliziterFreigabenPfad
    ? path.resolve(opts.betreiberFreigabenPfad)
    : path.join(REPO_WURZEL, STANDARD_BETREIBER_FREIGABEN_PFAD);
  const freigabenLeserPfad = typeof opts.betreiberFreigabenLeserPfad === "string" && opts.betreiberFreigabenLeserPfad.trim()
    ? path.resolve(opts.betreiberFreigabenLeserPfad)
    : path.join(REPO_WURZEL, STANDARD_BETREIBER_FREIGABEN_LESER_PFAD);

  let altplanQuelle;
  try {
    altplanQuelle = await readFile(pfad, "utf8");
  } catch (err) {
    if (err && typeof err === "object" && err.code === "ENOENT") {
      return Object.freeze({
        vorhanden: false,
        uebersprungen: true,
        ok: true,
        status: "uebersprungen",
        pfad,
        modus: null,
        code: null,
        meldung: "altplan-upload.mjs nicht vorhanden — Schalterprüfung übersprungen.",
      });
    }
    return Object.freeze({
      vorhanden: false,
      uebersprungen: false,
      ok: false,
      status: "lesefehler",
      pfad,
      fehler: err instanceof Error ? err.message : "Datei nicht lesbar.",
      modus: null,
      code: null,
      meldung: null,
    });
  }

  let freigabenQuelle = null;
  if (ALTPLAN_DYNAMISCH_MUSTER.test(altplanQuelle)) {
    const importQuellen = istFreigegebenImportQuellen(altplanQuelle);
    const zielPfad = !expliziterFreigabenPfad
      && importQuellen.length === 1
      && importQuellen[0] === "../lib/betreiber-freigaben-leser.mjs"
      ? freigabenLeserPfad
      : freigabenPfad;
    try {
      freigabenQuelle = await readFile(zielPfad, "utf8");
      if (zielPfad === freigabenPfad
        && !FREIGABEN_EXPORT_MUSTER.test(freigabenQuelle)
        && reexportiertLeserUnveraendert(freigabenQuelle)) {
        const siblingLeserPfad = expliziterFreigabenPfad
          ? path.join(path.dirname(zielPfad), "betreiber-freigaben-leser.mjs")
          : freigabenLeserPfad;
        freigabenQuelle = await readFile(siblingLeserPfad, "utf8");
      }
    } catch (err) {
      if (!(err && typeof err === "object" && err.code === "ENOENT")) {
        return Object.freeze({
          vorhanden: true,
          uebersprungen: false,
          ok: false,
          status: "lesefehler",
          pfad: zielPfad,
          fehler: err instanceof Error ? err.message : "Datei nicht lesbar.",
          modus: "betreiber_freigabe_dynamisch",
          code: null,
          meldung: null,
        });
      }
      freigabenQuelle = null;
    }
  }

  const erg = pruefeAltplanUploadSchalterQuelle(altplanQuelle, freigabenQuelle);
  return Object.freeze({
    vorhanden: true,
    uebersprungen: false,
    ok: erg.ok,
    status: erg.ok ? "ok" : "verletzt",
    pfad,
    modus: erg.modus,
    code: erg.code,
    meldung: erg.meldung,
  });
}

/** Führt Compose-, EICAR- und ALTPLAN_UPLOAD_AN-Prüfung gemeinsam aus. */
export async function dokSidecarPruefungAusfuehren(opts = {}) {
  const pfad = typeof opts.composePfad === "string" && opts.composePfad.trim()
    ? path.resolve(opts.composePfad)
    : path.join(REPO_WURZEL, STANDARD_COMPOSE_PFAD);
  const composeOpts = typeof opts.overlay === "boolean" ? { overlay: opts.overlay } : {};
  const [compose, eicar, schalter] = await Promise.all([
    pruefeComposeDatei(pfad, composeOpts),
    pruefeEicarAblehnungLokal(opts),
    pruefeAltplanUploadSchalter(opts),
  ]);
  const exitCode = compose.status === "lesefehler" || schalter.status === "lesefehler"
    ? 2
    : (compose.ok && eicar.ok && schalter.ok ? 0 : 1);
  return Object.freeze({ ok: exitCode === 0, exitCode, compose, eicar, schalter });
}

async function haupt() {
  const aus = argsAuswerten(process.argv.slice(2));
  if (!aus.ok) {
    console.error(aus.fehler);
    return 2;
  }
  const ergebnis = await dokSidecarPruefungAusfuehren({
    composePfad: aus.composePfad,
    overlay: aus.overlay ? true : undefined,
  });
  if (aus.json) {
    console.log(JSON.stringify(ergebnis, null, 2));
    return ergebnis.exitCode;
  }
  const c = ergebnis.compose;
  console.log(`COMPOSE  ${c.status.toUpperCase()}  ${c.pfad}`);
  for (const v of c.verletzungen) console.log(`         - [${v.code}] ${v.meldung}`);
  for (const h of c.hinweise) console.log(`         * ${h}`);
  const s = ergebnis.schalter;
  console.log(`SCHALTER ${s.status.toUpperCase()}  modus=${s.modus || "-"}  ${s.pfad}`);
  if (!s.ok && s.meldung) console.log(`         - [${s.code}] ${s.meldung}`);
  const e = ergebnis.eicar;
  console.log(`EICAR    ${e.ok ? "OK" : "FEHLER"}  befall=${e.befallErkannt} sauber=${e.sauberAkzeptiert} failClosed=${e.failClosedUnverbunden && e.failClosedFehler} keinLeak=${e.keinLeak}`);
  return ergebnis.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await haupt();
}
