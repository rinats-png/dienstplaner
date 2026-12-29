/* ==========================================================================
   ALTPLAN-ZUORDNUNGEN — HTTP-Endpunkte (ALT-06 § 5)

     GET  /api/altplan/zuordnungen?standortId=&vorlageId=
     POST /api/altplan/zuordnungen
     POST /api/altplan/zuordnungen/:id/widerrufen

   Schutzregeln:
   - Aktiv nur bei `CENTRIC_ALTPLAN_VORSCHAU=true` oder `CENTRIC_ALTPLAN_UPLOAD_LOKAL=true`
     (`ALTPLAN_UPLOAD_AN` bleibt fest `false`!).
   - Nur wirksame Rolle `leitung` (403 für `planer`, `mitarbeiter`, `betriebsrat`,
     `subplaner`, `betreiber`, `demo`, `nurSicherung`, `intelligence`, `platzhalter`).
   - CSRF-/Herkunftsprüfung (`herkunftErlaubt`) auf jedem `POST`.
   - Fremde `mandantId` in Query oder Body → strikt `403`.
   - `bestaetigtVon` / `geaendertVon` / `widerrufenVon` und `zeitpunkt` stammen
     ausschließlich vom Server; Audit-Protokoll nennt keinen `rohCode` / Klartext.
   ========================================================================== */
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { altplanVorschauAn, kiNotschalterGreift } from "../lib/schalter.mjs";
import { istAltplanUploadLokalAktiv } from "./altplan-upload.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  AltplanMappingsFehler,
  altplanMappingsFuerScope,
  altplanMappingSpeichern,
  altplanMappingWiderrufen,
  hatVerbotenenSchluessel,
} from "../lib/import/altplan-mappings-store.mjs";

const BASIS_PFAD = "/api/altplan/zuordnungen";
const WIDERRUF_MUSTER = /^\/api\/altplan\/zuordnungen\/([A-Za-z0-9_-]{1,64})\/widerrufen$/;
const ERLAUBTE_ROLLEN = new Set(["leitung"]);
const SPEICHERN_FELDER = new Set(["id", "mandantId", "standortId", "vorlageId", "typ", "rohCode", "ziel", "legendeHash"]);
const WIDERRUF_FELDER = new Set(["mandantId", "standortId", "vorlageId"]);

const RUMPF_MAX = 16 * 1024;
const standardStore = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
});

function fehlerStatus(code) {
  if (code === "NICHT_GEFUNDEN") return 404;
  if (code === "ZU_VIELE_MAPPINGS") return 409;
  if (code === "SPEICHER_KORRUPT" || code === "SPEICHER_NICHT_VERFUEGBAR") return 503;
  return 400;
}

function oeffentlichEintrag(e) {
  const istAbwesenheit = e.ziel && e.ziel.rolle === "abwesenheit";
  return {
    id: e.id,
    mandantId: e.mandantId,
    standortId: e.standortId,
    vorlageId: e.vorlageId,
    typ: e.typ,
    normCode: istAbwesenheit ? null : e.normCode,
    ziel: e.ziel,
    legendeHash: e.legendeHash ?? null,
    status: e.status,
    widerrufen: e.widerrufen,
    version: e.version,
    bestaetigtAm: e.bestaetigtAm,
    ...(e.widerrufenAm ? { widerrufenAm: e.widerrufenAm } : {}),
  };
}

/** @param {Record<string, any>} o */
export function erzeugeAltplanZuordnungenHandler(o = {}) {
  const storeHolen = typeof o.store === "function" ? o.store : standardStore;
  const aktivFn = typeof o.aktiv === "function"
    ? o.aktiv
    : () => altplanVorschauAn() || istAltplanUploadLokalAktiv();

  async function behandeln(req) {
    const url = new URL(req.url);
    const pfad = url.pathname;
    const istBasis = pfad === BASIS_PFAD;
    const widerrufMatch = istBasis ? null : pfad.match(WIDERRUF_MUSTER);
    if (!istBasis && !widerrufMatch) return antwort({ fehler: "Gibt es nicht." }, 404);
    if (!aktivFn()) return antwort({ fehler: "Gibt es nicht." }, 404);

    if (istBasis && req.method !== "GET" && req.method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405);
    }
    if (widerrufMatch && req.method !== "POST") {
      return antwort({ fehler: "Methode nicht erlaubt." }, 405);
    }
    if (req.method === "POST" && !herkunftErlaubt(req)) {
      return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
    }

    try {
      const st = storeHolen();
      const s = (await arbeitssitzungLesen(req, { store: st })).sitzung;
      if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
      const tor = await sitzungsRaumTor(st, s);
      if (tor) return tor;
      if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true
        || s.support === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true
        || (typeof s.person !== "string" && typeof s.person !== "number")) {
        return antwort({ fehler: "Keine Berechtigung." }, 403);
      }

      const gelesen = await bestandLesenStreng(st, s.bestand);
      const bestand = gelesen && gelesen.bestand;
      const rolleWirksam = wirksameRolle(s, bestand);
      if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!ERLAUBTE_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);
      const mandant = eigenerMandant(bestand, s);
      if (!mandant || kiNotschalterGreift(s.bestand, mandant.id)) return antwort({ fehler: "Gibt es nicht." }, 404);

      const bz = await bremse("altplanzuordnungen", kennungPerson(s));
      if (!bz.frei) return zuVielAntwort(bz.wartet);

      if (req.method === "GET") {
        const mandantParams = url.searchParams.getAll("mandantId");
        if (mandantParams.some((x) => x !== mandant.id)) {
          return antwort({ fehler: "Keine Berechtigung." }, 403);
        }
        const standortId = url.searchParams.get("standortId") || "";
        const vorlageId = url.searchParams.get("vorlageId") || "";
        const ergebnis = await altplanMappingsFuerScope({
          storeHolen,
          raum: s.bestand,
          mandantId: mandant.id,
          standortId,
          vorlageId,
        });
        return antwort({
          ok: true,
          scope: { mandantId: mandant.id, standortId: standortId.trim(), vorlageId: vorlageId.trim() },
          eintraege: ergebnis.eintraege.map(oeffentlichEintrag),
        });
      }

      const contentType = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (contentType !== "application/json") {
        return antwort({ fehler: "Bitte JSON senden.", code: "MEDIENTYP_UNGUELTIG" }, 415);
      }

      const roh = await req.text().catch(() => null);
      if (roh === null) {
        return antwort({ fehler: "Ungültige Anfrage.", code: "EINGABE_UNGUELTIG" }, 400);
      }
      if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX) {
        return antwort({ fehler: "Anfrage zu groß.", code: "EINGABE_ZU_GROSS" }, 413);
      }
      let rumpf = null;
      try { rumpf = JSON.parse(roh); } catch { rumpf = null; }
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
      if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf) || hatVerbotenenSchluessel(rumpf)) {
        return antwort({ fehler: "Ungültige Anfrage.", code: "EINGABE_UNGUELTIG" }, 400);
      }
      const erlaubteFelder = widerrufMatch ? WIDERRUF_FELDER : SPEICHERN_FELDER;
      if (Object.keys(rumpf).some((k) => !erlaubteFelder.has(k))) {
        return antwort({ fehler: "Ungültiges Feld.", code: "EINGABE_UNGUELTIG" }, 400);
      }
      if (Object.hasOwn(rumpf, "mandantId") && rumpf.mandantId !== mandant.id) {
        return antwort({ fehler: "Keine Berechtigung." }, 403);
      }

      if (!widerrufMatch && rumpf && rumpf.ziel && typeof rumpf.ziel === "object" && rumpf.ziel.rolle === "abwesenheit") {
        return antwort({ fehler: "Abwesenheitskürzel werden aus Datenschutzgründen nicht gespeichert.", code: "ABWESENHEIT_NICHT_ERLAUBT" }, 400);
      }

      if (rumpf && rumpf.ziel && typeof rumpf.ziel === "object" && rumpf.ziel.rolle === "dienst") {
        const dienste = Array.isArray(mandant.dienstarten) ? mandant.dienstarten : [];
        if (typeof rumpf.ziel.dienstId !== "string" || !dienste.some((d) => d && String(d.id) === rumpf.ziel.dienstId.trim())) {
          return antwort({ fehler: "Unbekannte Dienstart.", code: "DIENST_UNBEKANNT" }, 400);
        }
      }

      const akteurId = String(s.person);
      const zeitpunkt = new Date().toISOString();

      if (widerrufMatch) {
        const res = await altplanMappingWiderrufen({
          storeHolen,
          raum: s.bestand,
          mandantId: mandant.id,
          standortId: rumpf.standortId,
          vorlageId: rumpf.vorlageId,
          id: widerrufMatch[1],
          akteurId,
          zeitpunkt,
        });
        await protokoll("info", kennungPerson(s), "altplan-zuordnungen", "widerrufen").catch(() => {});
        return antwort({ ok: true, eintrag: oeffentlichEintrag(res.eintrag) });
      }

      const res = await altplanMappingSpeichern({
        storeHolen,
        raum: s.bestand,
        mandantId: mandant.id,
        standortId: rumpf.standortId,
        vorlageId: rumpf.vorlageId,
        id: rumpf.id,
        typ: rumpf.typ,
        rohCode: rumpf.rohCode,
        ziel: rumpf.ziel,
        legendeHash: rumpf.legendeHash,
        akteurId,
        zeitpunkt,
      });
      await protokoll("info", kennungPerson(s), "altplan-zuordnungen", "gespeichert").catch(() => {});
      return antwort({ ok: true, eintrag: oeffentlichEintrag(res.eintrag) }, res.neuAngelegt ? 201 : 200);
    } catch (e) {
      if (e instanceof AltplanMappingsFehler) {
        return antwort({ fehler: e.message, code: e.code }, fehlerStatus(e.code));
      }
      if (voruebergehend(e)) {
        return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal." }, 503);
      }
      await protokoll("fehler", kennungPerson(null), "altplan-zuordnungen", "Fehler bei Altplan-Zuordnungen").catch(() => {});
      return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
    }
  }

  return behandeln;
}

export default erzeugeAltplanZuordnungenHandler();

export const config = {
  path: [BASIS_PFAD, `${BASIS_PFAD}/*`],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
  aktiv: () => altplanVorschauAn() || istAltplanUploadLokalAktiv(),
};
