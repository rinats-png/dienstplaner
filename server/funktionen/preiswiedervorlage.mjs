import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen, sitzungPersonGilt } from "../lib/arbeitssitzung.mjs";
import { unterRaumsperre } from "../lib/bestand.mjs";
import { betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { sitzungsRaumTor, raumBedienbar } from "../lib/loeschbuch.mjs";
import { eigenerMandant, wirksameRolle, darf } from "../lib/rechte.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort } from "../lib/schutz.mjs";
import { vertraegeAuflisten, vertragSchluessel } from "../lib/vertragsstatus-ablage.mjs";
import { preisAktiv, preisKontext, preisAnsicht, preisAendern, PreisFehler, fingerabdruck, PRAEFIX } from "../lib/preiswiedervorlage.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";

export const config = { path: ["/api/preiswiedervorlage"], rumpfMax: 16384, lesegrenze: true };
const antwort = (daten, status = 200) => Response.json(daten, { status, headers: { "Cache-Control": "no-store" } });
const gesperrt = () => antwort({ fehler: "Persönliche Anmeldung mit zweitem Faktor erforderlich." }, 403);

async function uebersicht(store) {
  const { vertraege, unlesbar } = await vertraegeAuflisten(store, { mitAnker: true });
  const liste = [];
  for (const { status, raum, mandantId } of vertraege) {
    if (status !== "aktiv") continue;
    const d = await store.get(PRAEFIX + vertragSchluessel(raum, mandantId), { type: "json" });
    const a = d?.angebote.at(-1);
    const faellig = ["offen", "abgelehnt"].includes(a?.status) && a.termine.betreiber.some(t => t.datum <= betriebstag());
    liste.push({ raum, mandantId, faellig, status: a?.status });
  }
  return antwort({ liste: liste.sort((a, b) => Number(b.faellig) - Number(a.faellig)), unlesbar });
}

export default async function preiswiedervorlage(req) {
  try {
    const post = req.method === "POST";
    if (!preisAktiv()) return antwort({ inaktiv: true }, 404);
    if (!post && req.method !== "GET") return antwort({}, 405);
    if (post && (!herkunftErlaubt(req) || !req.headers.get("content-type")?.startsWith("application/json"))) return gesperrt();
    const store = getStore({ name: "centric", consistency: "strong" });
    const s = (await arbeitssitzungLesen(req, { store }))?.sitzung;
    if (!s || s.zweifaktor !== true || s.demo || s.platzhalter || s.support || s.nurSicherung || s.intelligence || qaBetreiberRaum(s)) return gesperrt();
    const intern = s.rolle === "betreiber";
    if (intern ? !s.konto : (!s.mandantId || s.person == null || !darf("leitung", "org.edit"))) return gesperrt();
    const k = kennungPerson(s);
    const bremst = await bremse(post ? "schreiben" : "bestandlesen", k);
    if (!bremst.frei) return zuVielAntwort(bremst.wartet);
    const b = post ? await req.json().catch(() => null) : Object.fromEntries(new URL(req.url).searchParams);
    if (!b || typeof b !== "object" || Array.isArray(b)) return antwort({ fehler: "Ungültige Angaben." }, 400);
    if (post && !(s.seit && Date.now() >= s.seit && Date.now() - s.seit < 20 * 60_000))
      return antwort({ fehler: "Bitte neu anmelden und den Stand prüfen." }, 403);
    if (intern && post) {
      const faktor = await betreiberFaktorFrisch({ store, k, sitzung: s, code: b.zweifaktor });
      if (faktor.antwort) return faktor.antwort;
      if (!faktor.aktiv) return gesperrt();
    }
    if (intern && !post && !b.raum && !b.mandantId) return await uebersicht(store);
    const raum = intern ? b.raum : s.bestand;
    const mandantId = intern ? b.mandantId : s.mandantId;
    try { vertragSchluessel(raum, mandantId); } catch { return antwort({ fehler: "Betrieb fehlt." }, 400); }
    if (!intern) {
      const tor = await sitzungsRaumTor(store, s);
      if (tor) return tor;
    } else if (!(await raumBedienbar(store, raum))) return gesperrt();
    return await unterRaumsperre(raum, async () => {
      if (!preisAktiv()) return gesperrt();
      const ctx = await preisKontext(store, raum, mandantId);
      if (!intern && (!sitzungPersonGilt(ctx.bestand, s) || eigenerMandant(ctx.bestand, s) !== ctx.m
        || wirksameRolle(s, ctx.bestand) !== "leitung" || !ctx.m.personen.some(p => String(p.id) === String(s.person) && p.rolle === "leitung"))) return gesperrt();
      const person = intern ? "betreiber-" + fingerabdruck(s.konto).slice(0, 16) : String(s.person);
      const ansicht = post ? await preisAendern(store, ctx, b, intern, person) : preisAnsicht(ctx, intern, person);
      return antwort({ ansicht });
    });
  } catch (e) {
    if (e instanceof PreisFehler) return antwort({ fehler: e.message }, 409);
    return antwort({ fehler: "Stand unklar. Vor einem weiteren Versuch neu laden." }, 503);
  }
}
