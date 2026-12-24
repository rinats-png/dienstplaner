/* ==========================================================================
   TOURENPLAN — HTTP-Handler (BE-12 P0.2, W-BP-AMB)

     GET  /api/tourenplan[?tag=JJJJ-MM-TT]
     POST /api/tourenplan   { touren?, tourenPlan?, tag? }

   Schutzregeln (fail-closed):
     - Authentifizierung (arbeitssitzungLesen): ohne Sitzung 401
     - Löschbuch-Freigabe des Raums (sitzungsRaumTor)
     - Keine Betreiber-, Demo-, Sicherungs-, Intelligence- oder Platzhalter-Sitzungen (403)
     - Wirksame Rolle (wirksameRolle) + 2FA-Prüfung (rollenSitzungOhneFaktor)
     - Lesen/Planen nur für `leitung` und `planer`; alle anderen 403
     - Mandantenbindung strikt aus der Sitzung (eigenerMandant); fremde mandantId → 404
     - Modul-Gate (modulAktiv): ohne gebuchtes/aktives `tourenplan` → 404
     - CSRF-Herkunftsprüfung bei POST (herkunftErlaubt → 403)
     - Strenge Rumpf- und Feldvalidierung (keine Patienten-Klardaten → 422)
     - Atomares Schreiben unter Raumsperre mit optimistischem Standvergleich (409)
   ========================================================================== */
import { getStore } from "../lib/ablage.mjs";
import { bremse, herkunftErlaubt, kennungPerson, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { bestandLesen, bestandLesenStreng, bestandSchreiben, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, eigenerMandant, sitzungsRolleBekannt, wirksameRolle } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { merkmalAus, sitzungBeenden } from "../lib/sitzungen.mjs";
import { modulAktiv } from "../lib/branchenmodule.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  echterTag,
  tourenplanBefunde,
  tourenplanRegistry,
  tourenplanZusammen,
} from "../lib/modul-tourenplan.mjs";

const RUMPF_MAX = 128 * 1024;
const ERLAUBTE_POST_FELDER = new Set(["touren", "tourenPlan", "tag"]);
const LESE_ROLLEN = new Set(["leitung", "planer"]);

const hat = (o, k) => !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

const tagEintraegeVon = (plan, tag) => {
  /** @type {Record<string, any>} */
  const out = {};
  if (!istObjekt(plan)) return out;
  const suffix = `|${tag}`;
  for (const [k, v] of Object.entries(plan)) {
    if (k.endsWith(suffix)) out[k] = v;
  }
  return out;
};

const sitzungGesperrt = (s) =>
  s.rolle === "betreiber"
  || !sitzungsRolleBekannt(s.rolle)
  || s.demo === true
  || s.nurSicherung === true
  || s.intelligence === true
  || s.platzhalter === true
  || (typeof s.person !== "string" && typeof s.person !== "number");

export default async function tourenplanBehandeln(req) {
  const url = new URL(req.url);
  if (url.pathname !== "/api/tourenplan") return antwort({ fehler: "Gibt es nicht." }, 404);
  if (req.method !== "GET" && req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (req.method === "POST" && !herkunftErlaubt(req)) {
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    const tor = await sitzungsRaumTor(store(), s);
    if (tor) return tor;
    if (sitzungGesperrt(s)) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const reg = tourenplanRegistry();

    if (req.method === "GET") {
      const bz = await bremse("lesen", kennungPerson(s));
      if (!bz.frei) return zuVielAntwort(bz.wartet);

      const gelesen = await bestandLesen(store(), s.bestand);
      const bestand = gelesen && gelesen.bestand;
      const rolleWirksam = wirksameRolle(s, bestand);
      if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!LESE_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

      const mandant = eigenerMandant(bestand, s);
      if (!mandant) return antwort({ fehler: "Gibt es nicht." }, 404);

      const fremderMandant = url.searchParams.get("mandantId");
      if (fremderMandant !== null && fremderMandant !== String(mandant.id)) {
        return antwort({ fehler: "Gibt es nicht." }, 404);
      }

      if (!modulAktiv(mandant, "tourenplan", reg)) {
        return antwort({ fehler: "Gibt es nicht.", code: "MODUL_INAKTIV" }, 404);
      }

      const tagParam = url.searchParams.get("tag");
      const tag = tagParam === null ? betriebstag() : tagParam;
      if (!echterTag(tag)) {
        return antwort({ fehler: "Ungültiges Datum (erwartet: JJJJ-MM-TT).", code: "TOUREN_DATUM" }, 422);
      }

      const touren = Array.isArray(mandant.touren) ? mandant.touren : [];
      const tourenPlan = tagEintraegeVon(mandant.tourenPlan, tag);
      const befunde = tourenplanBefunde(mandant, tag, { module: reg, heute: tag });

      return antwort({
        ok: true,
        modul: "tourenplan",
        tag,
        touren,
        tourenPlan,
        befunde,
        schreibrecht: {
          touren: darf(rolleWirksam, "org.edit"),
          tourenPlan: darf(rolleWirksam, "org.edit") || darf(rolleWirksam, "plan.edit.all"),
        },
      });
    }

    const bz = await bremse("schreiben", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    const roh = await req.text();
    if (roh.length > RUMPF_MAX) {
      return antwort({ fehler: "Anfrage zu groß.", code: "TOUREN_ZU_GROSS" }, 413);
    }
    /** @type {any} */
    let rumpf = null;
    try {
      rumpf = JSON.parse(roh);
    } catch {
      return antwort({ fehler: "Ungültiges JSON.", code: "TOUREN_FORM" }, 400);
    }
    if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
    if (!istObjekt(rumpf)) {
      return antwort({ fehler: "Ungültige Eingabe.", code: "TOUREN_FORM" }, 422);
    }

    if (hat(rumpf, "mandantId") || hat(rumpf, "raum") || hat(rumpf, "bestand")) {
      return antwort({ fehler: "Gibt es nicht.", code: "TOUREN_MANDANT" }, 404);
    }
    for (const k of Object.keys(rumpf)) {
      if (!ERLAUBTE_POST_FELDER.has(k)) {
        return antwort({ fehler: `Unerlaubtes Feld „${String(k).slice(0, 40)}“ (keine Patienten-Klardaten erlaubt).`, code: "TOUREN_FELD" }, 422);
      }
    }

    const tag = hat(rumpf, "tag") ? rumpf.tag : betriebstag();
    if (!echterTag(tag)) {
      return antwort({ fehler: "Ungültiges Datum (erwartet: JJJJ-MM-TT).", code: "TOUREN_DATUM" }, 422);
    }

    return await unterRaumsperre(s.bestand, async () => {
      const gelesen = await bestandLesenStreng(store(), s.bestand);
      const bestand = gelesen && gelesen.bestand;
      const rolleWirksam = wirksameRolle(s, bestand);
      if (rollenSitzungOhneFaktor(s, rolleWirksam)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!LESE_ROLLEN.has(rolleWirksam)) return antwort({ fehler: "Keine Berechtigung." }, 403);

      const mandant = eigenerMandant(bestand, s);
      if (!mandant) return antwort({ fehler: "Gibt es nicht." }, 404);
      if (!modulAktiv(mandant, "tourenplan", reg)) {
        return antwort({ fehler: "Gibt es nicht.", code: "MODUL_INAKTIV" }, 404);
      }

      const kandidat = { ...mandant };
      if (hat(rumpf, "touren")) kandidat.touren = rumpf.touren;
      if (hat(rumpf, "tourenPlan")) kandidat.tourenPlan = rumpf.tourenPlan;

      const erg = tourenplanZusammen(
        mandant,
        kandidat,
        { rolle: rolleWirksam, darf: (recht) => darf(rolleWirksam, recht), demo: s.demo === true },
        { module: reg, pruefeModul: true, jetzt: Date.now() },
      );
      if (!erg.ok) {
        await protokoll("schreiben", kennungPerson(s), "abgewiesen", `Tourenplan: ${erg.code}`, {
          rolle: rolleWirksam,
          mandantId: mandant.id,
        }).catch(() => {});
        return antwort({ fehler: erg.grund, code: erg.code }, erg.status);
      }

      const aktualisiert = { ...mandant };
      if (erg.touren !== undefined) aktualisiert.touren = erg.touren;
      else delete aktualisiert.touren;
      if (erg.tourenPlan !== undefined) aktualisiert.tourenPlan = erg.tourenPlan;
      else delete aktualisiert.tourenPlan;

      const neuerBestand = {
        ...bestand,
        mandanten: bestand.mandanten.map((x) => (x && String(x.id) === String(mandant.id) ? aktualisiert : x)),
      };
      const geschrieben = await bestandSchreiben(store(), s.bestand, neuerBestand, {
        erwarteterStand: gelesen.stand,
        durch: "tourenplan",
      });
      if (!geschrieben || geschrieben.ok === false) {
        return antwort({ fehler: "Der Stand wurde inzwischen geändert. Bitte neu laden.", code: "KONFLIKT" }, 409);
      }

      await protokoll("schreiben", kennungPerson(s), "tourenplan", erg.protokollhinweis, {
        rolle: rolleWirksam,
        mandantId: mandant.id,
      }).catch(() => {});

      const befunde = tourenplanBefunde(aktualisiert, tag, { module: reg, heute: tag });
      return antwort({
        ok: true,
        modul: "tourenplan",
        tag,
        touren: erg.touren ?? [],
        tourenPlan: tagEintraegeVon(erg.tourenPlan, tag),
        befunde,
        protokollhinweis: erg.protokollhinweis,
      });
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht möglich. Bitte gleich noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "tourenplan", "Fehler im Tourenplan").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Bitte noch einmal versuchen." }, 500);
  }
}

export const config = {
  path: "/api/tourenplan",
  rumpfMax: RUMPF_MAX,
  aktiv: () => true,
  lesegrenze: true,
};
