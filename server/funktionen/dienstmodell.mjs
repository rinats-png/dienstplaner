/* ==========================================================================
   P0-B — API-Endpunkte für automatische Dienstmodellanalyse & Übernahme

   Auto-geladenes Routenmodul (keine Änderung an server/server.mjs nötig):
     POST /api/dienstmodell/vergleichen
     POST /api/dienstmodell/uebernehmen-vorschau
     POST /api/dienstmodell/uebernehmen

   Sicherheit & Bestandsschutz:
   - Ohne Sitzung -> 401; Demo / nurSicherung / unbekannte Rolle -> 403.
   - Vergleichen: leitung, planer, kunde (eigener Mandant) sowie betreiber
     ausschließlich mit aktiver §-19-Support-Freigabe oder im isolierten QA-Raum.
   - Vorschau & Übernahme: ausschließlich leitung, kunde (eigener Mandant;
     kein Betreiber-Schreibzugriff gemäß § 3 AVV; keine stille Rückwirkung:
     abDatum >= heute + 1, keine Änderung abgeschlossener Monate).
   - Übernahme legt genau EIN neues Schichtmodell an, befristet bestehende
     Zuordnungen zum Vortag (abDatum - 1), lässt vergangene Pläne,
     abweichungen und abwesenheiten unberührt, schreibt einen Audit-Eintrag
     und liefert einen 1-Klick-Rückweg (`rueckweg`).
   ========================================================================== */
import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesen, bestandSchreiben, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht } from "../lib/betreiber-zweifaktor.mjs";
import { bremse, herkunftErlaubt, kennungPerson, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { supportGrantAktivPruefen } from "../lib/supportzugriff.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { addDays } from "../lib/regelwerk.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { monatAbgeschlossen } from "../lib/monatsabschluss-stand.mjs";
import { DIENSTMODELL_BIBLIOTHEK, bestandAlsModell, modellAufBetriebAbbilden, modellById } from "../lib/engine/dienstmodell-bibliothek.mjs";
import { STANDARD_SEED, parseSeed, berechneGruppenVersatz, personenVerteilen, simuliereDienstmodell } from "../lib/engine/dienstmodell-simulator.mjs";
import { vergleicheKandidaten } from "../lib/engine/dienstmodell-bewertung.mjs";
import { gueltigesDatum, modellVerzeichnis } from "../lib/schichtmodell-kern.mjs";
import { SCHICHTMODELL_GRENZEN, pruefeModelle, pruefeZuordnungen } from "../lib/schichtzuordnung.mjs";
import { mitTarifHinweis, tarifWegPruefen } from "../lib/tarif-weg.mjs";

const RUMPF_MAX = 65536;
const PFADE = new Set([
  "/api/dienstmodell/vergleichen",
  "/api/dienstmodell/uebernehmen-vorschau",
  "/api/dienstmodell/uebernehmen",
]);
const VERGLEICH_ROLLEN = new Set(["leitung", "planer", "kunde", "betreiber"]);
const UEBERNAHME_ROLLEN = new Set(["leitung", "kunde"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

function monateImZeitraum(von, bis) {
  const out = [];
  let ym = von.slice(0, 7);
  const ende = bis.slice(0, 7);
  while (ym <= ende) {
    out.push(ym);
    const [j, mo] = ym.split("-").map(Number);
    const nMo = mo === 12 ? 1 : mo + 1;
    const nJ = mo === 12 ? j + 1 : j;
    ym = `${String(nJ).padStart(4, "0")}-${String(nMo).padStart(2, "0")}`;
  }
  return out;
}

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const cur = stapel.pop();
    if (!cur || typeof cur !== "object") continue;
    for (const k of Object.keys(cur)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) return true;
      if (cur[k] && typeof cur[k] === "object") stapel.push(cur[k]);
    }
  }
  return false;
}

async function leseJson(req) {
  const txt = await req.text();
  if (Buffer.byteLength(txt, "utf8") > RUMPF_MAX) return { status: 413, koerper: { fehler: "Anfrage zu groß." } };
  let daten;
  try { daten = txt ? JSON.parse(txt) : {}; } catch { return { status: 400, koerper: { fehler: "Ungültiges JSON." } }; }
  if (!daten || typeof daten !== "object" || Array.isArray(daten) || hatVerbotenenSchluessel(daten)) {
    return { status: 400, koerper: { fehler: "Ungültige Eingabedaten." } };
  }
  if (zuTief(daten)) return { status: 400, koerper: zuTiefRumpf() };
  return { status: 200, daten };
}

function sha256Kurz(obj) {
  return createHash("sha256").update(JSON.stringify(obj)).digest("hex").slice(0, 16);
}

function kanonisch(wert) {
  if (wert === null || wert === undefined) return null;
  if (Array.isArray(wert)) return wert.map(kanonisch);
  if (typeof wert === "object") {
    const out = {};
    for (const k of Object.keys(wert).sort()) out[k] = kanonisch(wert[k]);
    return out;
  }
  return wert;
}

function aufloesenModell(m, modellId) {
  if (modellId === "bestand") return bestandAlsModell(m);
  return modellById(modellId);
}

function baueVorschau(m, body, heute) {
  const modellId = typeof body.modellId === "string" ? body.modellId : "";
  const modell = aufloesenModell(m, modellId);
  if (!modell || modell.id === "bestand") {
    return { fehler: "Unbekanntes oder nicht übernehmbares Zielmodell.", code: "MODELL_UNGUELTIG", status: 400 };
  }
  const abDatumRoh = typeof body.abDatum === "string" ? body.abDatum : "";
  if (!abDatumRoh || !gueltigesDatum(abDatumRoh)) {
    return {
      fehler: "Bitte ein gültiges Kalenderdatum (JJJJ-MM-TT) als Startdatum angeben.",
      code: "DATUM_UNGUELTIG",
      status: 422,
    };
  }
  const abDatum = abDatumRoh;
  const fruehestens = addDays(heute, 1);
  if (abDatum < fruehestens) {
    return {
      fehler: `Übernahme darf nicht rückwirkend erfolgen. Frühestens zulässiges Startdatum ist ${fruehestens}.`,
      code: "RUECKWIRKEND_VERBOTEN",
      fruehestens,
      status: 422,
    };
  }
  const vortag = addDays(abDatum, -1);
  if (monatAbgeschlossen(m, vortag)) {
    return {
      fehler: `Der Vortagsmonat ${vortag.slice(0, 7)} ist bereits abgeschlossen und kann nicht geändert werden.`,
      code: "MONAT_ABGESCHLOSSEN",
      status: 422,
    };
  }
  if (monatAbgeschlossen(m, abDatum)) {
    return {
      fehler: `Der Monat ${abDatum.slice(0, 7)} ist bereits abgeschlossen und kann nicht geändert werden.`,
      code: "MONAT_ABGESCHLOSSEN",
      status: 422,
    };
  }
  for (const alt of Array.isArray(m.schichtmodelle) ? m.schichtmodelle : []) {
    if (alt && alt.aktiv !== false && (!alt.gueltigBis || alt.gueltigBis >= abDatum)) {
      if (typeof alt.gueltigAb === "string" && alt.gueltigAb > abDatum) {
        return {
          fehler: `Bestehendes Modell ${alt.id || ""} beginnt erst am ${alt.gueltigAb} (nach dem Startdatum ${abDatum}).`,
          code: "INTERVALL_INVERTIERT",
          status: 422,
        };
      }
    }
  }

  const horizont = typeof body.horizont === "string" ? body.horizont : "monat";
  const seed = parseSeed(body.seed, STANDARD_SEED);
  const rohName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : modell.name;
  const modellNamePersist = String(rohName).slice(0, SCHICHTMODELL_GRENZEN.nameLaenge);
  const dienstMappingNorm = body.dienstMapping && typeof body.dienstMapping === "object" && !Array.isArray(body.dienstMapping)
    ? kanonisch(body.dienstMapping)
    : null;
  const vorher = simuliereDienstmodell(m, bestandAlsModell(m), { stichtag: abDatum, horizont, seed });
  const verteilungsModus = typeof body.verteilungsModus === "string" && body.verteilungsModus
    ? body.verteilungsModus
    : "balanciert";
  const manuelleZuordnungNorm = body.manuelleZuordnung && typeof body.manuelleZuordnung === "object" && !Array.isArray(body.manuelleZuordnung)
    ? kanonisch(body.manuelleZuordnung)
    : null;
  const gruppenAnzahl = Math.max(1, Number(modell.gruppen) || 1);
  const nachher = simuliereDienstmodell(m, modell, {
    stichtag: abDatum,
    horizont,
    seed,
    dienstMapping: dienstMappingNorm,
    verteilungsModus,
    manuelleZuordnung: manuelleZuordnungNorm,
  });
  const verteilung = personenVerteilen(m, gruppenAnzahl, nachher.von, nachher.bis, verteilungsModus, manuelleZuordnungNorm);
  for (const p of verteilung.regulaer) {
    for (const z of Array.isArray(p && p.schichtmodellZuordnungen) ? p.schichtmodellZuordnungen : []) {
      if (z && typeof z === "object" && (!z.gueltigBis || z.gueltigBis >= abDatum)) {
        if (typeof z.gueltigAb === "string" && z.gueltigAb > abDatum) {
          return {
            fehler: `Bestehende Zuordnung ${z.id || ""} beginnt erst am ${z.gueltigAb} (nach dem Startdatum ${abDatum}).`,
            code: "INTERVALL_INVERTIERT",
            status: 422,
          };
        }
      }
    }
  }
  for (const ym of monateImZeitraum(nachher.von, nachher.bis)) {
    if (monatAbgeschlossen(m, ym)) {
      return {
        fehler: `Der Monat ${ym} im Vorschauzeitraum ist bereits abgeschlossen und kann nicht geändert werden.`,
        code: "MONAT_ABGESCHLOSSEN",
        status: 422,
      };
    }
  }

  const bestehendeAbweichungenImZeitraum = Object.keys(m.abweichungen || {})
    .filter((k) => {
      const d = k.slice(k.lastIndexOf("|") + 1);
      return d >= abDatum && d <= nachher.bis;
    }).length;
  const bestehendeAbwesenheitenImZeitraum = (Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [])
    .filter((a) => a && a.von && a.bis && a.bis >= abDatum && a.von <= nachher.bis).length;

  const vorschauKern = {
    mandantId: m.id,
    modellId: modell.id,
    modellName: modell.name,
    name: modellNamePersist,
    abDatum,
    horizont,
    seed,
    verteilungsModus,
    manuelleZuordnung: manuelleZuordnungNorm,
    dienstMapping: dienstMappingNorm,
    zeitraum: { von: nachher.von, bis: nachher.bis, tage: nachher.tage },
    betroffenePersonen: nachher.zuordnung.regulaerAnzahl,
    reservePoolUnveraendert: nachher.zuordnung.reserveAnzahl,
    bestehendeAbweichungenImZeitraum,
    bestehendeAbwesenheitenImZeitraum,
    deckungsgradVorher: vorher.besetzung.deckungsgradPct,
    deckungsgradNachher: nachher.besetzung.deckungsgradPct,
    unterdeckteVorher: vorher.besetzung.unterdeckteSchichten,
    unterdeckteNachher: nachher.besetzung.unterdeckteSchichten,
    ruhezeitVorher: vorher.legalitaet.ruhezeitVerletzungen,
    ruhezeitNachher: nachher.legalitaet.ruhezeitVerletzungen,
    freischichtenVorschlagJahr: nachher.sollzeit.freischichtenVorschlagJahr,
    checklisteRecht: modell.rechtlicheVoraussetzungen ? modell.rechtlicheVoraussetzungen.pruefungVorUebernahme : [],
  };
  return {
    status: 200,
    vorschau: {
      ...vorschauKern,
      vorschauHash: sha256Kurz(vorschauKern),
      hinweis: "Bestehende Abweichungen, Abwesenheiten und vergangene/abgeschlossene Monate bleiben vollständig erhalten.",
    },
    modell,
  };
}

/**
 * Kernhandler für die 3 P0-B-Endpunkte (direkt in Vitest injizierbar).
 * @param {Request} req
 * @param {{ store?: any, sitzungLesenFn?: Function, bestandLesenFn?: Function, bestandSchreibenFn?: Function, protokollFn?: Function, heute?: string }} [deps]
 */
export async function dienstmodellBehandeln(req, deps = {}) {
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  const url = new URL(req.url);
  if (!PFADE.has(url.pathname)) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    const store = deps.store || getStore("centric");
    const sitzungFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
    const lesenFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesen;
    const schreibenFn = typeof deps.bestandSchreibenFn === "function" ? deps.bestandSchreibenFn : bestandSchreiben;
    const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
    const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
    const supportGrantFn = typeof deps.supportGrantPruefenFn === "function" ? deps.supportGrantPruefenFn : supportGrantAktivPruefen;
    const heute = gueltigesDatum(deps.heute) ? deps.heute : betriebstag(new Date());

    const rohS = await sitzungFn(req, { store });
    const s = rohS && typeof rohS === "object" && "sitzung" in rohS ? rohS.sitzung : rohS;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || !sitzungsRolleBekannt(s.rolle)) {
      return antwort({ fehler: "Keine Berechtigung für die Dienstmodellanalyse." }, 403);
    }
    if (s.rolle === "betreiber" && betreiberPflicht() && s.zweifaktor !== true) {
      return antwort({ fehler: "Für Betreibersitzungen ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const brauchtUebernahme = url.pathname !== "/api/dienstmodell/vergleichen";
    const raum = s.bestand || s.raum;
    if (s.rolle !== "betreiber" && raum) {
      const tor = await sitzungsRaumTor(store, s);
      if (tor) return tor;
    }

    const eingabe = await leseJson(req);
    if (eingabe.status !== 200) return antwort(eingabe.koerper, eingabe.status);
    const body = eingabe.daten;

    const rohB = await lesenFn(store, raum);
    const bestand = rohB && typeof rohB === "object" && "bestand" in rohB ? rohB.bestand : rohB;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!(brauchtUebernahme ? UEBERNAHME_ROLLEN : VERGLEICH_ROLLEN).has(rolle)) {
      return antwort({ fehler: "Keine Berechtigung für diesen Vorgang." }, 403);
    }
    if (!bestand || !Array.isArray(bestand.mandanten)) return antwort({ fehler: "Bestand nicht gefunden." }, 404);
    const eigener = rolle === "betreiber" ? null : eigenerMandant(bestand, s);
    const mandantId = typeof body.mandantId === "string" && body.mandantId
      ? body.mandantId
      : (eigener ? eigener.id : (s.mandantId || (bestand.mandanten[0] && bestand.mandanten[0].id)));
    if (rolle === "betreiber") {
      const qaRaum = qaBetreiberRaum(s);
      if (qaRaum && raum && qaRaum !== raum) {
        return antwort({
          fehler: "Zugriff auf fremden Datenraum im QA-Modus nicht erlaubt.",
          code: "QA_RAUM_VERWEIGERT",
        }, 403);
      }
      const istLeseVergleich = url.pathname === "/api/dienstmodell/vergleichen";
      if (!istLeseVergleich) {
        const istQaRaum = Boolean(qaRaum && raum && qaRaum === raum);
        if (!istQaRaum) {
          const zielVorab = bestand.mandanten.find((x) => x && x.id === mandantId);
          const grantCheck = await supportGrantFn({
            store,
            raum,
            mandantId,
            grantId: typeof body.supportGrantId === "string" ? body.supportGrantId : (typeof body.grantId === "string" ? body.grantId : null),
            betreiberSitzung: s,
            mandantVorab: zielVorab,
          });
          if (!grantCheck || grantCheck.aktiv !== true) {
            return antwort({
              fehler: "Betreiberzugriff auf Mandanten-Dienstmodelle erfordert eine aktive Support-Freigabe (§ 19) oder einen isolierten QA-Raum.",
              code: "SUPPORT_FREIGABE_ERFORDERLICH",
            }, 403);
          }
        }
      }
    }
    const m = bestand.mandanten.find((x) => x && x.id === mandantId);
    if (!m) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
    if (rolle !== "betreiber" && (!eigener || eigener.id !== m.id)) {
      return antwort({ fehler: "Zugriff auf fremden Betrieb verweigert." }, 403);
    }

    const bremsArt = url.pathname === "/api/dienstmodell/uebernehmen" ? "schreiben" : "gutachten";
    const bremseErg = await bremseFn(bremsArt, kennungPerson(s));
    if (!bremseErg.frei) return zuVielAntwort(bremseErg.wartet);

    const pruefeTarifDM = async (zielM, r, artDM) => (r === "betreiber"
      ? { ok: true, erg: null }
      : tarifWegPruefen({
        store,
        s: { ...s, rolle: r, bestand: raum },
        betrieb: zielM,
        funktionsNr: "F8",
        stichtag: heute,
        pfad: url.pathname,
        art: artDM,
        k: kennungPerson(s),
        wer: { rolle: r, weg: url.pathname, verfahren: "POST" },
      }));

    // 1. POST /api/dienstmodell/vergleichen
    if (url.pathname === "/api/dienstmodell/vergleichen") {
      const tarifDM = await pruefeTarifDM(m, rolle, "lesen");
      if (!tarifDM.ok) return tarifDM.response;
      const t0 = Date.now();
      const seed = parseSeed(body.seed, STANDARD_SEED);
      const horizont = typeof body.horizont === "string" ? body.horizont : "vollzyklus";
      let stichtag;
      if (body.stichtag === undefined || body.stichtag === null || body.stichtag === "") {
        stichtag = addDays(heute, 1);
      } else if (gueltigesDatum(body.stichtag)) {
        stichtag = body.stichtag;
      } else {
        return antwort({ fehler: "Bitte ein gültiges Kalenderdatum (JJJJ-MM-TT) als Stichtag angeben.", code: "DATUM_UNGUELTIG" }, 422);
      }
      const wunschIds = Array.isArray(body.kandidatIds) && body.kandidatIds.length
        ? [...new Set(body.kandidatIds.filter((x) => typeof x === "string"))]
        : ["bestand", ...DIENSTMODELL_BIBLIOTHEK.filter((x) => !body.branche || x.branchen.includes(body.branche)).map((x) => x.id)];
      if (!wunschIds.includes("bestand")) wunschIds.unshift("bestand");

      const modelle = wunschIds.map((id) => aufloesenModell(m, id)).filter(Boolean);
      const simulationen = modelle.map((mod) => simuliereDienstmodell(m, mod, {
        stichtag,
        horizont,
        seed,
        mitAbwesenheiten: body.mitAbwesenheiten !== false,
        ausfallModi: body.ausfallModi,
        verteilungsModus: body.verteilungsModus || "balanciert",
        dienstMapping: body.dienstMapping || null,
      }));
      const rangfolge = vergleicheKandidaten(simulationen, body.gewichte || null);
      return mitTarifHinweis(antwort({
        ok: true,
        mandantId: m.id,
        rangfolge,
        meta: {
          seed,
          horizont,
          stichtag,
          anzahlKandidaten: rangfolge.length,
          dauerMs: Date.now() - t0,
        },
      }), tarifDM.erg);
    }

    // 2. POST /api/dienstmodell/uebernehmen-vorschau
    if (url.pathname === "/api/dienstmodell/uebernehmen-vorschau") {
      const tarifDM = await pruefeTarifDM(m, rolle, "lesen");
      if (!tarifDM.ok) return tarifDM.response;
      const res = baueVorschau(m, body, heute);
      if (res.status !== 200) return mitTarifHinweis(antwort({ fehler: res.fehler, code: res.code, fruehestens: res.fruehestens }, res.status), tarifDM.erg);
      return mitTarifHinweis(antwort({ ok: true, vorschau: res.vorschau }), tarifDM.erg);
    }

    // 3. POST /api/dienstmodell/uebernehmen (serialisiert unter Raumsperre)
    const sperrSchluessel = raum || `mandant:${m.id}`;
    return await unterRaumsperre(sperrSchluessel, async () => {
      const rohG = await lesenFn(store, raum);
      const bG = rohG && typeof rohG === "object" && "bestand" in rohG ? rohG.bestand : rohG;
      const sG = rohG && typeof rohG === "object" && "stand" in rohG ? rohG.stand : undefined;
      const rolleG = wirksameRolle(s, bG);
      if (rollenSitzungOhneFaktor(s, rolleG)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!UEBERNAHME_ROLLEN.has(rolleG)) {
        return antwort({ fehler: "Keine Berechtigung für diesen Vorgang." }, 403);
      }
      if (!bG || !Array.isArray(bG.mandanten)) return antwort({ fehler: "Bestand nicht gefunden." }, 404);
      const eigenerG = rolleG === "betreiber" ? null : eigenerMandant(bG, s);
      const mG = bG.mandanten.find((x) => x && x.id === m.id);
      if (!mG) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
      if (rolleG !== "betreiber" && (!eigenerG || eigenerG.id !== mG.id)) {
        return antwort({ fehler: "Zugriff auf fremden Betrieb verweigert." }, 403);
      }
      const tarifDM = await pruefeTarifDM(mG, rolleG, "schreiben");
      if (!tarifDM.ok) return tarifDM.response;

      const res = baueVorschau(mG, body, heute);
      if (res.status !== 200) return antwort({ fehler: res.fehler, code: res.code, fruehestens: res.fruehestens }, res.status);
      if (body.checklisteBestaetigt !== true) {
        return antwort({ fehler: "Bitte die rechtliche Checkliste vor der Übernahme ausdrücklich bestätigen.", code: "CHECKLISTE_OFFEN" }, 422);
      }
      const { vorschau, modell } = res;
      if (typeof body.vorschauHash !== "string" || !body.vorschauHash || body.vorschauHash !== vorschau.vorschauHash) {
        return antwort({
          fehler: "Die Vorschau ist nicht aktuell oder fehlt. Bitte die Auswirkungsvorschau erneut prüfen und bestätigen.",
          code: "VORSCHAU_VERALTET",
        }, 422);
      }

      const vortag = addDays(vorschau.abDatum, -1);
      const neueBestand = structuredClone(bG);
      const zm = neueBestand.mandanten.find((x) => x && x.id === mG.id);
      if (!Array.isArray(zm.schichtmodelle)) zm.schichtmodelle = [];

      const datumKompakt = vorschau.abDatum.replace(/-/g, "");
      const safeModellId = String(modell.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
      const basisId = `dm-${safeModellId}-${datumKompakt}`;
      const vorhandeneIds = new Set(zm.schichtmodelle.map((x) => x && x.id).filter(Boolean));
      let neuId = basisId;
      let suffix = 2;
      while (vorhandeneIds.has(neuId)) {
        neuId = `${basisId}-${suffix}`;
        suffix += 1;
      }

      const abbildung = modellAufBetriebAbbilden(modell, zm.dienstarten, vorschau.dienstMapping || null);
      const abgebildeteTage = modell.tage.map((t) => (!t || t === "-" ? "-" : abbildung.mapping[t] || t));
      const modellName = vorschau.name;
      const jetztIso = new Date().toISOString();
      const wer = kennungPerson(s);

      // Vollständiger, schema-validierter Eintrag gemäß MODELL_FELDER_ERLAUBT in schichtzuordnung.mjs
      const gruppenAnzahl = Math.max(1, Number(modell.gruppen) || 1);
      const versatzTage = Number.isInteger(modell.versatzTage) && modell.versatzTage >= 0 ? modell.versatzTage : 0;
      const speicherEintrag = {
        id: neuId,
        name: modellName,
        tage: abgebildeteTage,
        vorlageId: modell.id,
        gruppen: gruppenAnzahl,
        versatzTage,
        gueltigAb: vorschau.abDatum,
        gueltigBis: null,
        aktiv: true,
        vorschauHash: vorschau.vorschauHash,
        uebernommenAm: jetztIso,
        uebernommenVon: wer,
        geaendertAm: jetztIso,
        geaendertVon: wer,
        version: 1,
      };
      if (zm.schichtmodelle.length + 1 > SCHICHTMODELL_GRENZEN.modelle) {
        return antwort({
          fehler: `Höchstens ${SCHICHTMODELL_GRENZEN.modelle} Schichtmodelle je Betrieb.`,
          code: "MODELL_ZU_VIELE",
        }, 422);
      }
      // Nur den neu anzulegenden Eintrag gegen das strenge Schema prüfen; ID-Eindeutigkeit ist oben gesichert,
      // bestehende Legacy-/Konti-Einträge (z. B. mit `wochen`, `gruppen`, `vollkonti`) dürfen die Übernahme nicht blockieren.
      const schemaFehler = pruefeModelle([speicherEintrag], zm.dienstarten);
      if (schemaFehler) {
        return antwort({
          fehler: schemaFehler.text,
          code: `MODELL_${schemaFehler.code}`,
        }, 422);
      }

      const vorherigeIds = [];
      for (const alt of zm.schichtmodelle) {
        const hatIntervall = alt && ("gueltigAb" in alt || "gueltigBis" in alt || "aktiv" in alt);
        if (hatIntervall && alt.aktiv !== false && (!alt.gueltigBis || alt.gueltigBis >= vorschau.abDatum)) {
          vorherigeIds.push({
            id: alt.id,
            gueltigBisAlt: alt.gueltigBis ?? null,
            aktivAlt: typeof alt.aktiv === "boolean" ? alt.aktiv : null,
            vorher: structuredClone(alt),
          });
          if (typeof alt.gueltigAb === "string" && alt.gueltigAb === vorschau.abDatum) {
            // Noch nicht gestartetes Modell am selben künftigen Tag ohne invertiertes Intervall ablösen.
            alt.aktiv = false;
          } else {
            alt.gueltigBis = vortag;
          }
          alt.geaendertAm = jetztIso;
          alt.geaendertVon = wer;
          alt.version = Number.isInteger(alt.version) && alt.version >= 1 ? alt.version + 1 : 1;
        }
      }

      zm.schichtmodelle.push(speicherEintrag);

      // Personen-Zuordnungen konsistent zur Simulation anlegen/befristen (Reserve/Nicht-Schicht unberührt).
      const verteilung = personenVerteilen(
        zm,
        gruppenAnzahl,
        vorschau.zeitraum.von,
        vorschau.zeitraum.bis,
        vorschau.verteilungsModus,
        vorschau.manuelleZuordnung,
      );
      const gruppenVersatz = berechneGruppenVersatz(modell, gruppenAnzahl);
      const zyklusLen = abgebildeteTage.length;
      const gruppenIndexJePerson = new Map();
      for (let gi = 0; gi < verteilung.gruppen.length; gi++) {
        for (const p of verteilung.gruppen[gi]) {
          gruppenIndexJePerson.set(String(p.id), gi);
        }
      }
      const modelleNeu = modellVerzeichnis(zm);
      const personenById = new Map((Array.isArray(zm.personen) ? zm.personen : [])
        .filter((p) => p && typeof p === "object")
        .map((p) => [String(p.id), p]));
      const vorhandeneZuordnungsIds = new Set();
      for (const p of personenById.values()) {
        if (!Array.isArray(p.schichtmodellZuordnungen)) continue;
        for (const z of p.schichtmodellZuordnungen) {
          if (z && typeof z.id === "string") vorhandeneZuordnungsIds.add(z.id);
        }
      }
      const eindeutigeZuordnungsId = (seedObj) => {
        const basis = `dmz-${sha256Kurz(seedObj).slice(0, 12)}`;
        let kandidat = basis;
        let idx = 2;
        while (vorhandeneZuordnungsIds.has(kandidat)) {
          kandidat = `${basis}-${idx}`.slice(0, SCHICHTMODELL_GRENZEN.kennungLaenge);
          idx += 1;
        }
        vorhandeneZuordnungsIds.add(kandidat);
        return kandidat;
      };

      const vorherigeZuordnungen = [];
      for (const [personId, gi] of gruppenIndexJePerson.entries()) {
        const p = personenById.get(personId);
        if (!p) continue;
        const hatteFeld = Object.prototype.hasOwnProperty.call(p, "schichtmodellZuordnungen");
        if (hatteFeld && !Array.isArray(p.schichtmodellZuordnungen)) {
          return antwort({
            fehler: `Schichtmodell-Zuordnungen von Person ${personId} sind keine gültige Liste.`,
            code: "ZUORDNUNG_FORM",
          }, 422);
        }
        const altListe = Array.isArray(p.schichtmodellZuordnungen) ? p.schichtmodellZuordnungen : [];
        const rawVersatz = gruppenVersatz[gi] || 0;
        const personVersatz = zyklusLen > 0 ? ((zyklusLen - (rawVersatz % zyklusLen)) % zyklusLen) : 0;
        const neueListe = [];
        if (altListe.length === 0) {
          // Implizites Betriebsmodell bis zum Vortag sichern, damit keine stille Rückwirkung entsteht.
          neueListe.push({
            id: eindeutigeZuordnungsId({ neuId, personId, k: "alt" }),
            modellId: "betrieb",
            gueltigAb: null,
            gueltigBis: vortag,
            geaendertAm: jetztIso,
            geaendertVon: wer,
            version: 1,
          });
        } else {
          for (const z of altListe) {
            if (!z || typeof z !== "object" || Array.isArray(z)) {
              neueListe.push(z);
              continue;
            }
            if (z.gueltigBis !== null && z.gueltigBis !== undefined && z.gueltigBis < vorschau.abDatum) {
              neueListe.push(z);
              continue;
            }
            if (typeof z.gueltigAb === "string" && z.gueltigAb === vorschau.abDatum) {
              continue;
            }
            if (typeof z.gueltigAb === "string" && z.gueltigAb > vorschau.abDatum) {
              return antwort({
                fehler: `Bestehende Zuordnung ${z.id || ""} beginnt erst am ${z.gueltigAb} (nach dem Startdatum ${vorschau.abDatum}).`,
                code: "INTERVALL_INVERTIERT",
              }, 422);
            }
            neueListe.push({
              ...z,
              gueltigBis: vortag,
              geaendertAm: jetztIso,
              geaendertVon: wer,
              version: Number.isInteger(z.version) && z.version >= 1 ? z.version + 1 : 1,
            });
          }
        }
        neueListe.push({
          id: eindeutigeZuordnungsId({ neuId, personId, k: "neu" }),
          modellId: neuId,
          gueltigAb: vorschau.abDatum,
          gueltigBis: null,
          versatz: personVersatz,
          geaendertAm: jetztIso,
          geaendertVon: wer,
          version: 1,
        });
        const zuordFehler = pruefeZuordnungen(neueListe, modelleNeu);
        if (zuordFehler) {
          return antwort({
            fehler: zuordFehler.text,
            code: `ZUORDNUNG_${zuordFehler.code}`,
          }, 422);
        }
        vorherigeZuordnungen.push({
          personId,
          hatteFeld,
          zuordnungenAlt: hatteFeld ? structuredClone(altListe) : null,
        });
        p.schichtmodellZuordnungen = neueListe;
      }

      const schreibOpt = sG !== undefined && sG !== null && sG !== "" ? { erwarteterStand: sG } : {};
      const schreibErg = await schreibenFn(store, raum, neueBestand, schreibOpt);
      if (schreibErg && schreibErg.ok === false) {
        return antwort({ fehler: "Gleichzeitige Änderung erkannt. Bitte neu laden.", code: schreibErg.grund || "konflikt" }, 409);
      }

      const uebernommenAntwort = { ...speicherEintrag };
      const rueckweg = {
        modellId: neuId,
        beendenAb: vorschau.abDatum,
        vorherigeModelle: vorherigeIds,
        vorherigeZuordnungen,
      };
      await auditFn(
        "schreiben",
        wer,
        "dienstmodell-uebernehmen",
        `modell=${modell.id},id=${neuId},ab=${vorschau.abDatum},hash=${vorschau.vorschauHash}`,
      ).catch(() => {});

      return mitTarifHinweis(antwort({
        ok: true,
        uebernommen: uebernommenAntwort,
        vorschau,
        rueckweg,
        entwurfHinweis: "Änderung wirkt frühestens ab dem gewählten Startdatum; bestehende Abweichungen, Abwesenheiten und vergangene Monate bleiben unberührt.",
      }), tarifDM.erg);
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    return antwort({ fehler: "Serverfehler bei der Dienstmodellanalyse." }, 500);
  }
}

/**
 * Wendet den von POST /api/dienstmodell/uebernehmen gelieferten `rueckweg`
 * rein und fail-closed auf einen Mandanten an (entfernt das übernommene
 * Schichtmodell, stellt vorherige Modelle sowie `person.schichtmodellZuordnungen`
 * vollständig wieder her).
 * @param {any} mandant
 * @param {any} rueckweg
 */
export function dienstmodellRueckwegAnwenden(mandant, rueckweg) {
  if (!mandant || typeof mandant !== "object" || Array.isArray(mandant) || hatVerbotenenSchluessel(rueckweg)) {
    return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültige Eingabedaten für den Rückweg." };
  }
  if (!rueckweg || typeof rueckweg !== "object" || Array.isArray(rueckweg)
    || typeof rueckweg.modellId !== "string" || !rueckweg.modellId
    || typeof rueckweg.beendenAb !== "string" || !gueltigesDatum(rueckweg.beendenAb)) {
    return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültige Rückweg-Daten." };
  }
  if (rueckweg.vorherigeModelle !== undefined && !Array.isArray(rueckweg.vorherigeModelle)) {
    return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültige Vorgängermodell-Liste im Rückweg." };
  }
  if (rueckweg.vorherigeZuordnungen !== undefined && !Array.isArray(rueckweg.vorherigeZuordnungen)) {
    return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültige Zuordnungs-Liste im Rückweg." };
  }
  const ziel = structuredClone(mandant);
  if (!Array.isArray(ziel.schichtmodelle)) {
    return { ok: false, code: "RUECKWEG_NICHT_GEFUNDEN", fehler: "Übernommenes Schichtmodell nicht gefunden." };
  }
  const modellIdx = ziel.schichtmodelle.findIndex((x) => x && x.id === rueckweg.modellId);
  if (modellIdx === -1) {
    return { ok: false, code: "RUECKWEG_NICHT_GEFUNDEN", fehler: `Schichtmodell ${rueckweg.modellId} ist nicht vorhanden.` };
  }

  const vorherigeModelle = rueckweg.vorherigeModelle || [];
  const vorherigeModellIds = new Set();
  for (const altInfo of vorherigeModelle) {
    if (!altInfo || typeof altInfo !== "object" || Array.isArray(altInfo)
      || typeof altInfo.id !== "string" || !altInfo.id
      || altInfo.id === rueckweg.modellId || vorherigeModellIds.has(altInfo.id)) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültiger Vorgängermodell-Eintrag im Rückweg." };
    }
    if (altInfo.vorher !== undefined && (!altInfo.vorher || typeof altInfo.vorher !== "object"
      || Array.isArray(altInfo.vorher) || altInfo.vorher.id !== altInfo.id)) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültiger Modell-Snapshot im Rückweg." };
    }
    if (ziel.schichtmodelle.findIndex((x) => x && x.id === altInfo.id) === -1) {
      return {
        ok: false,
        code: "RUECKWEG_KONFLIKT",
        fehler: `Vorgängermodell ${altInfo.id} ist nicht mehr vorhanden.`,
      };
    }
    vorherigeModellIds.add(altInfo.id);
  }

  // Kein anderes Modell ab beendenAb (Ausnahme: durch taggleichen Wechsel deaktiviertes Vorgängermodell).
  for (const x of ziel.schichtmodelle) {
    if (!x || typeof x !== "object" || x.id === rueckweg.modellId) continue;
    if (typeof x.gueltigAb === "string" && x.gueltigAb >= rueckweg.beendenAb) {
      const taggleichErsetzt = vorherigeModellIds.has(x.id)
        && x.aktiv === false && x.gueltigAb === rueckweg.beendenAb;
      if (!taggleichErsetzt) {
        return {
          ok: false,
          code: "RUECKWEG_KONFLIKT",
          fehler: `Es existiert bereits ein anderes Schichtmodell (${x.id || "unbekannt"}) ab ${x.gueltigAb}.`,
        };
      }
    }
  }

  const vorherigeZuordnungen = rueckweg.vorherigeZuordnungen || [];
  const personenAlle = Array.isArray(ziel.personen) ? ziel.personen : null;
  if (vorherigeZuordnungen.length && !personenAlle) {
    return { ok: false, code: "RUECKWEG_KONFLIKT", fehler: "Personenbestand fehlt für den Zuordnungs-Rückweg." };
  }
  const personenMap = new Map((personenAlle || []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  const geplantePersonIds = new Set();
  for (const eintrag of vorherigeZuordnungen) {
    if (!eintrag || typeof eintrag !== "object" || Array.isArray(eintrag)
      || typeof eintrag.personId !== "string" || !eintrag.personId
      || typeof eintrag.hatteFeld !== "boolean" || geplantePersonIds.has(eintrag.personId)) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültiger Zuordnungs-Rückweg." };
    }
    if (eintrag.hatteFeld && !Array.isArray(eintrag.zuordnungenAlt)) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: "Ungültiger Zuordnungs-Snapshot im Rückweg." };
    }
    const p = personenMap.get(eintrag.personId);
    if (!p) {
      return {
        ok: false,
        code: "RUECKWEG_KONFLIKT",
        fehler: `Person ${eintrag.personId} ist für den Rückweg nicht mehr vorhanden.`,
      };
    }
    const aktuell = Array.isArray(p.schichtmodellZuordnungen) ? p.schichtmodellZuordnungen : [];
    if (!aktuell.some((z) => z && z.modellId === rueckweg.modellId)) {
      return {
        ok: false,
        code: "RUECKWEG_KONFLIKT",
        fehler: `Die Zuordnung von Person ${eintrag.personId} verweist nicht mehr auf ${rueckweg.modellId}.`,
      };
    }
    geplantePersonIds.add(eintrag.personId);
  }

  // Auch bei leerer vorherigeZuordnungen-Liste: keine fremde Referenz auf modellId, keine Zuordnung ab beendenAb.
  for (const p of personenAlle || []) {
    if (!p || typeof p !== "object" || !Array.isArray(p.schichtmodellZuordnungen)) continue;
    for (const z of p.schichtmodellZuordnungen) {
      if (!z || typeof z !== "object") continue;
      if (z.modellId === rueckweg.modellId && !geplantePersonIds.has(String(p.id))) {
        return {
          ok: false,
          code: "RUECKWEG_KONFLIKT",
          fehler: `Person ${p.id} verweist außerhalb des Rückwegs auf ${rueckweg.modellId}.`,
        };
      }
      if (z.modellId !== rueckweg.modellId && typeof z.gueltigAb === "string" && z.gueltigAb >= rueckweg.beendenAb) {
        return {
          ok: false,
          code: "RUECKWEG_KONFLIKT",
          fehler: `Für Person ${p.id} existiert bereits eine konkurrierende Schichtmodell-Zuordnung ab ${z.gueltigAb}.`,
        };
      }
    }
  }

  ziel.schichtmodelle.splice(modellIdx, 1);

  let wiederhergestellteModelle = 0;
  const gepruefteModelle = [];
  for (const altInfo of vorherigeModelle) {
    const altIdx = ziel.schichtmodelle.findIndex((x) => x && x.id === altInfo.id);
    if (altInfo.vorher) {
      ziel.schichtmodelle[altIdx] = structuredClone(altInfo.vorher);
    } else {
      const mAlt = ziel.schichtmodelle[altIdx];
      mAlt.gueltigBis = altInfo.gueltigBisAlt ?? null;
      if (typeof altInfo.aktivAlt === "boolean") mAlt.aktiv = altInfo.aktivAlt;
    }
    gepruefteModelle.push(ziel.schichtmodelle[altIdx]);
    wiederhergestellteModelle += 1;
  }

  // Eindeutige Modell-IDs sicherstellen und wiederhergestellte Modelle streng validieren.
  const modellIds = new Set();
  for (const x of ziel.schichtmodelle) {
    if (!x || typeof x !== "object" || typeof x.id !== "string") continue;
    if (modellIds.has(x.id)) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: `Doppelte Modellkennung ${x.id} nach Rückweg.` };
    }
    modellIds.add(x.id);
  }
  if (gepruefteModelle.length) {
    const mFehler = pruefeModelle(gepruefteModelle, ziel.dienstarten);
    if (mFehler) {
      return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: mFehler.text };
    }
  }

  let wiederhergestelltePersonen = 0;
  const verzNach = modellVerzeichnis(ziel);
  for (const eintrag of vorherigeZuordnungen) {
    const p = personenMap.get(eintrag.personId);
    if (eintrag.hatteFeld) {
      p.schichtmodellZuordnungen = structuredClone(eintrag.zuordnungenAlt);
      const zFehler = pruefeZuordnungen(p.schichtmodellZuordnungen, verzNach);
      if (zFehler) {
        return { ok: false, code: "RUECKWEG_UNGUELTIG", fehler: zFehler.text };
      }
    } else {
      delete p.schichtmodellZuordnungen;
    }
    wiederhergestelltePersonen += 1;
  }

  return {
    ok: true,
    mandant: ziel,
    entferntesModellId: rueckweg.modellId,
    wiederhergestellteModelle,
    wiederhergestelltePersonen,
  };
}

export default (req) => dienstmodellBehandeln(req);

export const config = {
  path: [
    "/api/dienstmodell/vergleichen",
    "/api/dienstmodell/uebernehmen-vorschau",
    "/api/dienstmodell/uebernehmen",
  ],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
