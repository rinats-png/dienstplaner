/* ==========================================================================
   VERTRAGSANNAHME-ANKER — Prüf- und Wächterhelfer (64-V4-A, rein lesend)

   Dünne, fail-closed Verdrahtung um `server/lib/vertragsannahme-anker.mjs`
   und `server/lib/vertragsannahme.mjs`:
     - Prüft Dateityp (kein Symlink/FIFO/Verzeichnis) und exakte POSIX-`0600`-
       Dateirechte der Ankerdatei mit `O_NOFOLLOW | O_NONBLOCK` und dev/ino-
       Abgleich gegen TOCTOU.
     - Führt eine rein lesende Hashketten- und Siegelprüfung über
       `annahmeAnkerSelbstpruefung` sowie optional eine Einzelkettenprüfung
       (`annahmeAnkerPruefen` / `kettePruefen`) aus.
     - Bietet einen fail-closed Wächter (`vertragsannahmeAnkerWaechter`) für
       Vertragsannahmen, der bei `FREIGEGEBENE_UNTERLAGEN === null`, fehlendem
       Anker, offenen Rechten, gebrochener Kette oder Abweichung sperrt.
     - Enthält einen rein lesenden Trockenlauf-CLI-Einstieg (keine Schreibflags).

   Schutzgrenzen bleiben unverändert:
     - `vertragsannahme-anker.mjs` und `vertragsannahme.mjs` werden nicht
       verändert; `FREIGEGEBENE_UNTERLAGEN` bleibt `null`.
     - Keine Ausgabe von Dateipfaden, `CENTRIC_PFEFFER`, HMAC-Kennungen,
       Raum- oder Betriebsnamen.
   ========================================================================== */

import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  annahmeAnkerKennung,
  annahmeAnkerPfad,
  annahmeAnkerPruefen,
  annahmeAnkerSelbstpruefung,
  annahmeAnkerValidieren,
  annahmeLesenVerankert,
} from "./vertragsannahme-anker.mjs";
import {
  freigegebeneUnterlagen,
  kettePruefen,
} from "./vertragsannahme.mjs";

const AUSGANG = Object.freeze({
  OK: 0,
  PRUEF_FEHLER: 1,
  KONFIG_FEHLER: 2,
});

/**
 * Öffnet die Ankerdatei genau einmal (`O_RDONLY | O_NOFOLLOW | O_NONBLOCK`),
 * prüft Dateityp, `dev`/`ino`-Kontinuität und exakte POSIX-`0600`-Dateirechte
 * und liest optional ihren Inhalt über denselben `FileHandle` (TOCTOU-frei).
 * @param {string} ankerPfad
 * @param {boolean} [mitInhalt]
 */
async function ankerSicherOeffnen(ankerPfad, mitInhalt = false) {
  if (typeof ankerPfad !== "string" || !ankerPfad.trim()) {
    return {
      ok: false,
      code: "ANKER_PFAD_UNGUELTIG",
      modusOktal: null,
      dateiTypOk: null,
      rechteOk: null,
      inhalt: null,
    };
  }
  const ziel = path.resolve(ankerPfad);
  /** @type {import("node:fs/promises").FileHandle | undefined} */
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink()) {
      return { ok: false, code: "ANKER_SYMLINK", modusOktal: null, dateiTypOk: false, rechteOk: null, inhalt: null };
    }
    if (!lst.isFile()) {
      return { ok: false, code: "ANKER_KEINE_DATEI", modusOktal: null, dateiTypOk: false, rechteOk: null, inhalt: null };
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      return { ok: false, code: "ANKER_KEINE_DATEI", modusOktal: null, dateiTypOk: false, rechteOk: null, inhalt: null };
    }
    let modusOktal = null;
    if (process.platform !== "win32") {
      const mode = st.mode & 0o777;
      modusOktal = `0${mode.toString(8).padStart(3, "0")}`;
      if ((mode & 0o077) !== 0) {
        return { ok: false, code: "ANKER_DATEIRECHTE_ZU_OFFEN", modusOktal, dateiTypOk: true, rechteOk: false, inhalt: null };
      }
      if (mode !== 0o600) {
        return { ok: false, code: "ANKER_DATEIRECHTE_UNGUELTIG", modusOktal, dateiTypOk: true, rechteOk: false, inhalt: null };
      }
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
        return { ok: false, code: "ANKER_DATEIBESITZER_FALSCH", modusOktal, dateiTypOk: true, rechteOk: false, inhalt: null };
      }
    }
    const inhalt = mitInhalt ? await fh.readFile("utf8") : null;
    return {
      ok: true,
      code: process.platform === "win32" ? "ANKER_DATEIRECHTE_NICHT_POSIX" : "ANKER_DATEIRECHTE_OK",
      modusOktal,
      dateiTypOk: true,
      rechteOk: true,
      inhalt,
    };
  } catch (e) {
    const ec = /** @type {any} */ (e).code;
    if (ec === "ENOENT") return { ok: false, code: "ANKER_DATEI_FEHLT", modusOktal: null, dateiTypOk: null, rechteOk: null, inhalt: null };
    if (ec === "ELOOP") return { ok: false, code: "ANKER_SYMLINK", modusOktal: null, dateiTypOk: false, rechteOk: null, inhalt: null };
    return { ok: false, code: "ANKER_NICHT_LESBAR", modusOktal: null, dateiTypOk: null, rechteOk: null, inhalt: null };
  } finally {
    if (fh) await fh.close();
  }
}

/**
 * Prüft rein lesend Dateityp (reguläre Datei, kein Symlink) und exakte `0600`-Dateirechte.
 * Gibt keine Dateipfade oder Dateiinhalte zurück.
 * @param {string} ankerPfad
 */
export async function vertragsannahmeAnkerDateirechtePruefen(ankerPfad) {
  const res = await ankerSicherOeffnen(ankerPfad, false);
  return Object.freeze({
    ok: res.ok,
    code: res.code,
    modusOktal: res.modusOktal,
    dateiTypOk: res.dateiTypOk,
    rechteOk: res.rechteOk,
  });
}

/**
 * Rein lesende Verifikation von Dateirechten (`0600`), Siegel, append-only
 * Nachweiskette und optional einer konkreten Vertragsannahme-Kette (`64-V4-A`).
 * @param {{
 *   ankerPfad?: string,
 *   zustandVerz?: string,
 *   pfeffer?: string,
 *   erwarteDatei?: boolean,
 *   store?: any,
 *   raum?: string,
 *   mandantId?: string,
 *   kette?: any[],
 * }} [opt]
 */
export async function vertragsannahmeAnkerKetteVerifizieren(opt = {}) {
  const selbstpruefung = await annahmeAnkerSelbstpruefung({
    ankerPfad: opt.ankerPfad,
    zustandVerz: opt.zustandVerz,
    pfeffer: opt.pfeffer,
    erwarteDatei: opt.erwarteDatei,
    store: opt.store,
  });

  /** @type {"ok" | "warnung" | "kritisch"} */
  let stufe = selbstpruefung.stufe;
  let code = selbstpruefung.code;
  const eskaliere = (/** @type {"ok" | "warnung" | "kritisch"} */ neueStufe, /** @type {string} */ neuerCode) => {
    const rang = { ok: 0, warnung: 1, kritisch: 2 };
    if (rang[neueStufe] > rang[stufe]) {
      stufe = neueStufe;
      code = neuerCode;
    } else if (rang[neueStufe] === rang[stufe] && code === "ANKER_OK") {
      code = neuerCode;
    }
  };

  let dateirechte = null;
  /** @type {string | null} */
  let ankerInhaltEinmalig = null;
  if (selbstpruefung.konfiguriert && selbstpruefung.pfefferVorhanden) {
    try {
      const ziel = await annahmeAnkerPfad({
        ankerPfad: opt.ankerPfad,
        zustandVerz: opt.zustandVerz,
        pfeffer: opt.pfeffer,
      });
      if (ziel && selbstpruefung.vorhanden) {
        const geoeffnet = await ankerSicherOeffnen(ziel, true);
        dateirechte = Object.freeze({
          ok: geoeffnet.ok,
          code: geoeffnet.code,
          modusOktal: geoeffnet.modusOktal,
          dateiTypOk: geoeffnet.dateiTypOk,
          rechteOk: geoeffnet.rechteOk,
        });
        if (!geoeffnet.ok) eskaliere("kritisch", geoeffnet.code);
        else ankerInhaltEinmalig = geoeffnet.inhalt;
      }
    } catch {
      eskaliere("kritisch", "ANKER_UEBERLAPPUNG");
    }
  }

  let kettenpruefung = null;
  const einzelPruefungGewuenscht = opt.kette !== undefined
    || ((opt.raum !== undefined || opt.mandantId !== undefined) && opt.store === undefined);
  if (einzelPruefungGewuenscht) {
    if (opt.kette === undefined) {
      kettenpruefung = Object.freeze({
        ok: false,
        code: "KETTE_FEHLT",
        ketteGueltig: false,
        ankerVorhanden: selbstpruefung.vorhanden,
        standSynchron: null,
        grund: "Vertragsannahme-Kette fehlt für Einzelprüfung.",
      });
      eskaliere("kritisch", "KETTE_FEHLT");
    } else if (!Array.isArray(opt.kette) || !kettePruefen(opt.kette)) {
      kettenpruefung = Object.freeze({
        ok: false,
        code: "KETTE_BESCHAEDIGT",
        ketteGueltig: false,
        ankerVorhanden: selbstpruefung.vorhanden,
        standSynchron: null,
        grund: "Vertragsannahme-Kette nicht unversehrt.",
      });
      eskaliere("kritisch", "KETTE_BESCHAEDIGT");
    } else if (!selbstpruefung.konfiguriert || !selbstpruefung.pfefferVorhanden || (dateirechte && !dateirechte.ok)) {
      kettenpruefung = Object.freeze({
        ok: false,
        code,
        ketteGueltig: true,
        ankerVorhanden: selbstpruefung.vorhanden,
        standSynchron: null,
        grund: "Anker ist nicht prüfbar.",
      });
    } else {
      try {
        let anker = null;
        if (ankerInhaltEinmalig !== null) {
          let parsed = null;
          try { parsed = JSON.parse(ankerInhaltEinmalig); } catch { /* unten fail-closed */ }
          anker = annahmeAnkerValidieren(parsed, { pfeffer: opt.pfeffer });
        }
        if (!anker) {
          kettenpruefung = Object.freeze({
            ok: false,
            code: "ANKER_DATEI_FEHLT",
            ketteGueltig: true,
            ankerVorhanden: false,
            standSynchron: null,
            grund: "Externer Anker fehlt.",
          });
          eskaliere("kritisch", "ANKER_DATEI_FEHLT");
        } else {
          const pr = annahmeAnkerPruefen(opt.raum, opt.mandantId, opt.kette, anker, { pfeffer: opt.pfeffer });
          if (pr.ok !== true) {
            kettenpruefung = Object.freeze({
              ok: false,
              code: "ANKER_ABWEICHEND",
              ketteGueltig: true,
              ankerVorhanden: true,
              standSynchron: false,
              grund: pr.grund,
            });
            eskaliere("kritisch", "ANKER_ABWEICHEND");
          } else {
            const k = annahmeAnkerKennung(opt.raum, opt.mandantId, opt.pfeffer);
            const standSynchron = opt.kette.length === anker.annahmen[k].anzahl;
            kettenpruefung = Object.freeze({
              ok: true,
              code: standSynchron ? "KETTE_SYNCHRON" : "KETTE_VERLAENGERT",
              ketteGueltig: true,
              ankerVorhanden: true,
              standSynchron,
              grund: null,
            });
          }
        }
      } catch {
        kettenpruefung = Object.freeze({
          ok: false,
          code: "ANKER_BESCHAEDIGT",
          ketteGueltig: true,
          ankerVorhanden: selbstpruefung.vorhanden,
          standSynchron: false,
          grund: "Externer Anker nicht gültig.",
        });
        eskaliere("kritisch", "ANKER_BESCHAEDIGT");
      }
    }
  }

  return Object.freeze({
    ok: stufe === "ok",
    nurLesend: true,
    trocken: true,
    stufe,
    code,
    selbstpruefung,
    dateirechte,
    kettenpruefung,
  });
}

/**
 * Fail-closed Wächter vor einer Vertragsannahme (schreibt nichts).
 * Sperrt insbesondere bei `FREIGEGEBENE_UNTERLAGEN === null`, fehlendem Anker,
 * offenen Dateirechten, gebrochener Kette oder Store/Anker-Abweichung.
 * @param {{
 *   ankerPfad?: string,
 *   zustandVerz?: string,
 *   pfeffer?: string,
 *   store?: any,
 *   raum?: string,
 *   mandantId?: string,
 *   kette?: any[],
 *   erlaubtOhneDatei?: boolean,
 * }} [opt]
 */
export async function vertragsannahmeAnkerWaechter(opt = {}) {
  const frei = freigegebeneUnterlagen();
  if (!frei) {
    return Object.freeze({
      ok: false,
      erlaubt: false,
      code: "UNTERLAGEN_NICHT_FREIGEGEBEN",
      grund: "Keine Unterlagenfassung zur Vertragsannahme freigegeben.",
      pruefung: null,
    });
  }

  const erlaubtOhneDatei = opt.erlaubtOhneDatei === true;
  const pruefung = await vertragsannahmeAnkerKetteVerifizieren({
    ankerPfad: opt.ankerPfad,
    zustandVerz: opt.zustandVerz,
    pfeffer: opt.pfeffer,
    erwarteDatei: !erlaubtOhneDatei,
    store: opt.store,
    raum: opt.raum,
    mandantId: opt.mandantId,
    kette: opt.kette,
  });

  if (!pruefung.ok) {
    return Object.freeze({
      ok: false,
      erlaubt: false,
      code: pruefung.code,
      grund: "Externer Vertragsannahme-Anker verweigert den Vorgang (fail-closed).",
      pruefung,
    });
  }

  if (opt.store && typeof opt.raum === "string" && typeof opt.mandantId === "string") {
    const gelesen = await annahmeLesenVerankert(opt.store, opt.raum, opt.mandantId, {
      mitAnker: true,
      ankerPfad: opt.ankerPfad,
      zustandVerz: opt.zustandVerz,
      pfeffer: opt.pfeffer,
    });
    if (gelesen.ok !== true) {
      return Object.freeze({
        ok: false,
        erlaubt: false,
        code: "ANKER_ABWEICHEND",
        grund: gelesen.grund,
        pruefung,
      });
    }
  }

  return Object.freeze({
    ok: true,
    erlaubt: true,
    code: pruefung.code,
    grund: null,
    pruefung,
  });
}

/**
 * Parst ausschließlich rein lesende Trockenlauf-Optionen.
 * Schreibflags (wie `--schreiben`) und unbekannte Optionen werden abgelehnt.
 * @param {string[]} argv
 */
export function argumenteParsen(argv) {
  let json = false;
  let erwarteDatei = false;
  /** @type {string | undefined} */
  let ankerPfad;
  /** @type {string | undefined} */
  let zustandVerz;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--trocken") {
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--erwarte-datei") {
      erwarteDatei = true;
      continue;
    }
    if (arg === "--anker-pfad") {
      const wert = argv[++i];
      if (!wert || !wert.trim()) return { ok: false, fehler: "Wert für --anker-pfad fehlt." };
      ankerPfad = wert;
      continue;
    }
    if (arg === "--zustand-verz") {
      const wert = argv[++i];
      if (!wert || !wert.trim()) return { ok: false, fehler: "Wert für --zustand-verz fehlt." };
      zustandVerz = wert;
      continue;
    }
    const optName = String(arg).split("=")[0].slice(0, 48);
    return { ok: false, fehler: `Unbekannte oder nicht erlaubte Option: ${optName}` };
  }

  return {
    ok: true,
    modus: "trocken",
    json,
    erwarteDatei,
    ankerPfad,
    zustandVerz,
  };
}

function alsText(ergebnis) {
  const s = ergebnis.selbstpruefung;
  return [
    `Status: ${ergebnis.ok ? "OK" : "ABGELEHNT"} (${ergebnis.stufe}, ${ergebnis.code})`,
    `Modus: rein lesender Trockenlauf`,
    `Eintraege: ${s.eintraege}, Nachweise: ${s.nachweise}`,
  ].join("\n");
}

/**
 * Führt den rein lesenden Trockenlauf der `64-V4-A`-Ankerprüfung aus.
 * @param {string[]} argv
 * @param {{ pfeffer?: string, ausgabe?: (text: string) => void }} [opt]
 */
export async function trockenLaufAusfuehren(argv, opt = {}) {
  const ausgabe = opt.ausgabe || ((text) => { process.stdout.write(`${text}\n`); });
  const parsed = argumenteParsen(argv);
  if (!parsed.ok) {
    const fehler = { ok: false, nurLesend: true, trocken: true, code: "ARGUMENT_UNGUELTIG", fehler: parsed.fehler };
    ausgabe(JSON.stringify(fehler));
    return AUSGANG.KONFIG_FEHLER;
  }
  const ergebnis = await vertragsannahmeAnkerKetteVerifizieren({
    ankerPfad: parsed.ankerPfad,
    zustandVerz: parsed.zustandVerz,
    pfeffer: opt.pfeffer,
    erwarteDatei: parsed.erwarteDatei,
  });
  ausgabe(parsed.json ? JSON.stringify(ergebnis) : alsText(ergebnis));
  return ergebnis.ok ? AUSGANG.OK : AUSGANG.PRUEF_FEHLER;
}

const istDirekt = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirekt) {
  trockenLaufAusfuehren(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }).catch(() => {
    process.stderr.write("FEHLER: Trockenlauf fehlgeschlagen.\n");
    process.exitCode = AUSGANG.PRUEF_FEHLER;
  });
}
