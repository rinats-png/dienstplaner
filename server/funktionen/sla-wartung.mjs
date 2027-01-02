import { vertragsdatenAn } from "../lib/schalter.mjs";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesen } from "../lib/bestand.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { eigenerMandant, darf, wirksameRolle, sitzungsRolleBekannt } from "../lib/rechte.mjs";
import { bremse, kennungPerson, herkunftErlaubt, protokoll, zuVielAntwort } from "../lib/schutz.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { raumTor } from "../lib/loeschbuch.mjs";
import { leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { istTestOderDemoraum } from "../lib/testraum.mjs";
import { vertraegeAuflisten, vertragSchluessel } from "../lib/vertragsstatus-ablage.mjs";
import { angezeigt, sicht, bereiche, jahresstand } from "../lib/sla-wartung.mjs";
import { slaLesen, slaAendern, slaZustellen, versandAn } from "../lib/sla-ablage.mjs";
import { Eingabefehler } from "../lib/sla-vorgaenge.mjs";

export const config = { path: "/api/sla-wartung", lesegrenze: true, rumpfMax: 8192 };
const antworte = (daten, status = 200) => Response.json(daten, { status, headers: { "cache-control": "no-store" } });
const nein = () => antworte({ fehler: "Keine Berechtigung." }, 403);

export default async function sla(req) {
  try {
    if (!["GET", "POST"].includes(req.method)) return antworte({}, 405);
    if (!herkunftErlaubt(req)) return nein();
    if (!vertragsdatenAn()) return antworte({}, 404);
    const store = getStore({ name: "centric", consistency: "strong" });
    const s = (await arbeitssitzungLesen(req, { store })).sitzung;
    if (!s) return antworte({ fehler: "Bitte neu anmelden." }, 401);
    if (!sitzungsRolleBekannt(s.rolle) || s.nurSicherung || s.intelligence || s.platzhalter || s.support || s.demo) return nein();
    const intern = s.rolle === "betreiber";
    const k = kennungPerson(s);
    const post = req.method === "POST";
    if ((post && !intern) || (intern && qaBetreiberRaum(s))) return nein();
    const limit = await bremse(post ? "schreiben" : "lesen", k);
    if (!limit.frei) return zuVielAntwort(limit.wartet);
    const query = new URL(req.url).searchParams;
    let ziel, leitung = false;
    if (intern) {
      if (!s.seit || Date.now() - s.seit >= 1200000) return antworte({ fehler: "Bitte frisch anmelden." }, 403);
      if (s.zweifaktor !== true) {
        await sitzungBeenden(merkmalAus(req));
        return antworte({ zweifaktor: "neu-anmelden" }, 401);
      }
      if (!post && !query.has("raum")) return antworte(await vertraegeAuflisten(store, { mitAnker: true }));
      ziel = { raum: query.get("raum"), mandantId: query.get("mandantId") };
      try { vertragSchluessel(ziel.raum, ziel.mandantId); } catch { return nein(); }
    } else {
      const tor = await raumTor(store, s.bestand, leseFolgeVon(s));
      if (tor) return tor;
      const { bestand } = await bestandLesen(store, s.bestand);
      const m = eigenerMandant(bestand, s);
      const rolle = wirksameRolle(s, bestand);
      if (!m || !rolle || istTestOderDemoraum(s.bestand, m)) return nein();
      if (rollenSitzungOhneFaktor(s, rolle)) {
        await sitzungBeenden(merkmalAus(req));
        return antworte({ zweifaktor: "neu-anmelden" }, 401);
      }
      ziel = { raum: s.bestand, mandantId: m.id };
      leitung = darf(rolle, "org.edit");
    }
    const jahr = Number(query.get("jahr") ?? betriebstag().slice(0, 4));
    if (!Number.isInteger(jahr) || jahr < 2000 || jahr > 2998) return antworte({}, 422);
    if (post) {
      const a = await req.json().catch(() => null);
      if (!a || typeof a !== "object" || Array.isArray(a)) return antworte({}, 400);
      const faktor = await betreiberFaktorFrisch({ store, k, sitzung: s, code: a.code });
      if (faktor?.antwort) return faktor.antwort;
      if (!faktor?.aktiv) return nein();
      await slaAendern(store, ziel, a);
      await protokoll("schreiben", k, "ok", "sla:" + a.aktion);
      await slaZustellen(store, ziel, Date.now() + 10000).catch(() => {});
    }
    const stand = await slaLesen(store, ziel);
    if (!stand) return antworte({ hinweise: [] });
    const { buch, v } = stand;
    const hinweise = buch.liste.filter(angezeigt).map(sicht);
    if (!intern && (!leitung || query.has("banner"))) return antworte({ hinweise });
    const statistik = jahresstand(v, buch.liste, jahr, Date.now(), intern);
    const verlauf = buch.liste.map((e) => ({
      ...sicht(e), ausfaelle: e.ausfaelle, angekuendigt: e.angekuendigt,
      historie: e.historie.map(({ aktion, am, von, bis }) => ({ aktion, am, von, bis })),
    }));
    return antworte({ hinweise, statistik, verlauf, ...(intern ? {
      liste: buch.liste, version: buch.version, anker: buch.anker, bereiche,
      pilot: Boolean(v.pilotRichtlinie), benanntAm: buch.benanntAm, versand: versandAn(),
    } : {}) });
  } catch (e) {
    if (e instanceof Eingabefehler) return antworte({ fehler: e.message }, 422);
    return antworte({ fehler: "Vertragsstand nicht verfügbar. Bitte neu laden." }, 503);
  }
}
