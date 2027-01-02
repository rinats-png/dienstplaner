/* ==========================================================================
   BETREIBER-HANDLER: WR-4-STATUS (ID 68, PR #907, rein lesend)

   Liefert ausschließlich den sachlichen, fail-closed Aktivierungs- und
   Integritätsstatus der WR-4-Zweitfreigabe (Betreiber-Wiederherstellung)
   aus `server/lib/betreiber-wiederherstellung.mjs`.

   Strikt fail-closed:
   - Nur GET (alle anderen Methoden → 405 mit Allow: GET)
   - Nur regulärer Betreiberzugang (Demo, Sicherung, Intelligence, Platzhalter → 403)
   - Unbedingte 2FA-Pflicht (`s.zweifaktor === true`, sonst Sitzung aus + 401)
   - `cache-control: no-store`, `x-content-type-options: nosniff`
   - 0 Secrets, 0 Teile, 0 Passphrases, 0 Token-/Hash-Material, 0 IDs, 0 Namen
   ========================================================================== */

import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bremse, kennungPerson, zuVielAntwort } from "../lib/schutz.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { epocheDateiLesen, zustandsVerzeichnis } from "../lib/schluesselepoche.mjs";
import {
  WR4_VERFAHREN,
  wr4BuchLesen,
  wr4SchalterAn,
  wr4VertrauenspersonenListe,
  wr4WirksamerStand,
} from "../lib/betreiber-wiederherstellung.mjs";

const SICHERE_KOPFZEILEN = Object.freeze({
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

const END_EREIGNISSE = new Set([
  "fall-eingeloest-beginn",
  "fall-eingeloest",
  "fall-widerrufen",
  "fall-abgelaufen",
]);

const antwort = (daten, status = 200, zusatzKopf = {}) => new Response(JSON.stringify(daten), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    ...SICHERE_KOPFZEILEN,
    ...zusatzKopf,
  },
});

const HEX64_RE = /^[0-9a-f]{64}$/;

/**
 * Zählt ausschließlich aktive, nicht widerrufene und durch das integritätsgeprüfte
 * externe Vorgangsbuch bestätigte Vertrauenspersonen (ohne Rohdaten auszugeben).
 * @param {Array<Record<string, any>>} vpListe
 * @param {Array<Record<string, any>>} buchEintraege
 */
function zaehleAktiveVertrauenspersonen(vpListe, buchEintraege) {
  const widerrufen = new Set();
  const hinterlegt = new Map();
  for (const e of buchEintraege) {
    if (!e || typeof e !== "object" || !e.vpId) continue;
    if (e.ereignis === "vp-widerrufen") widerrufen.add(e.vpId);
    else if (e.ereignis === "vp-hinterlegt") hinterlegt.set(e.vpId, e);
  }
  let aktiv = 0;
  for (const v of vpListe) {
    if (!v || v.status !== "aktiv" || widerrufen.has(v.id)) continue;
    if (!WR4_VERFAHREN.includes(v.verifikationsArt)) continue;
    if (typeof v.zugangKennungHash !== "string" || !HEX64_RE.test(v.zugangKennungHash)) continue;
    if (typeof v.faktorIdHash !== "string" || !HEX64_RE.test(v.faktorIdHash)) continue;
    const pNorm = String(v.personId ?? "").trim().toLowerCase();
    if (!v.hinterlegtVon || String(v.hinterlegtVon).trim().toLowerCase() === pNorm) continue;
    const buchEintrag = hinterlegt.get(v.id);
    if (!buchEintrag || buchEintrag.verfahren !== v.verifikationsArt) continue;
    if (buchEintrag.akteur && String(buchEintrag.akteur).trim().toLowerCase() === pNorm) continue;
    aktiv += 1;
  }
  return { aktiv, widerrufen };
}

export default async (req) => {
  if (req.method !== "GET") {
    return antwort({ fehler: "Methode nicht erlaubt." }, 405, { allow: "GET" });
  }

  const store = getStore({ name: "centric", consistency: "strong" });
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
  if (s.rolle !== "betreiber") return antwort({ fehler: "Nur für den Betreiber." }, 403);
  if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return antwort({ fehler: "Keine Berechtigung." }, 403);
  }
  if (qaBetreiberRaum(s)) {
    return antwort({ fehler: "Globaler WR-4-Status ist für raumgebundene QA-Betreibersitzungen gesperrt.", code: "QA_RAUM_VERWEIGERT" }, 403);
  }
  if (s.zweifaktor !== true) {
    try {
      await sitzungBeenden(merkmalAus(req));
    } catch {
      return antwort({ fehler: "Sitzung konnte nicht beendet werden. Bitte erneut anmelden." }, 503);
    }
    return antwort(
      { fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" },
      401,
    );
  }

  const bz = await bremse("lesen", kennungPerson(s));
  if (!bz.frei) return zuVielAntwort(bz.wartet);

  const schalterAn = wr4SchalterAn(process.env);
  const buch = await wr4BuchLesen();
  if (!buch.ok) {
    return antwort({
      ok: false,
      aktiv: false,
      schalterAn,
      stand: "fehler",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: null,
      buchOk: false,
      buchEintraege: null,
      offeneFaelle: null,
      freigegebeneFaelle: null,
    }, 503);
  }

  let vpListe;
  const faelleRoh = [];
  try {
    vpListe = await wr4VertrauenspersonenListe(store);
    const liste = await store.list({ prefix: "betreiber-wr4:fall:" });
    const blobs = liste && Array.isArray(liste.blobs) ? liste.blobs : [];
    for (const b of blobs) {
      if (!b || typeof b.key !== "string") continue;
      const f = await store.get(b.key, { type: "json" });
      if (f && typeof f === "object" && typeof f.fallId === "string") {
        faelleRoh.push(f);
      }
    }
  } catch {
    return antwort({
      ok: false,
      aktiv: false,
      schalterAn,
      stand: "fehler",
      vertrauenspersonen: 0,
      vertrauenspersonenGesamt: null,
      buchOk: true,
      buchEintraege: buch.eintraege.length,
      offeneFaelle: null,
      freigegebeneFaelle: null,
    }, 503);
  }

  const { aktiv: aktiveVp, widerrufen } = zaehleAktiveVertrauenspersonen(vpListe, buch.eintraege);
  const beendeteFaelle = new Set(
    buch.eintraege
      .filter((e) => e && typeof e === "object" && e.fallId && END_EREIGNISSE.has(e.ereignis))
      .map((e) => e.fallId),
  );

  /** @type {{gebunden: false} | {gebunden: true, epoche: string | null}} */
  let ep = { gebunden: false };
  const hatGebundeneFaelle = faelleRoh.some((f) => f.epocheGebunden === true);
  const umgebung = String(process.env.NODE_ENV || "").trim().toLowerCase();
  const epochePflicht = umgebung !== "development" && umgebung !== "test";
  if (faelleRoh.length > 0 && (hatGebundeneFaelle || epochePflicht)) {
    try {
      const gelesen = await epocheDateiLesen(zustandsVerzeichnis());
      ep = gelesen && typeof gelesen.epoche === "string" && gelesen.epoche
        ? { gebunden: true, epoche: gelesen.epoche }
        : { gebunden: true, epoche: null };
    } catch {
      ep = { gebunden: true, epoche: null };
    }
  }

  const jetztMs = Date.now();
  let offeneFaelle = 0;
  let freigegebeneFaelle = 0;
  for (const f of faelleRoh) {
    if (beendeteFaelle.has(f.fallId)) continue;
    const fallStand = wr4WirksamerStand(f, jetztMs, ep);
    if (fallStand === "offen") {
      offeneFaelle += 1;
    } else if (fallStand === "freigegeben") {
      const vpId = f.freigabe && f.freigabe.vpId;
      if (vpId && !widerrufen.has(vpId)) freigegebeneFaelle += 1;
    }
  }

  const aktiv = schalterAn && aktiveVp >= 1;
  const stand = !schalterAn ? "inaktiv" : aktiv ? "aktiv" : "ausstehend";

  return antwort({
    ok: true,
    aktiv,
    schalterAn,
    stand,
    vertrauenspersonen: aktiveVp,
    vertrauenspersonenGesamt: vpListe.length,
    buchOk: true,
    buchEintraege: buch.eintraege.length,
    offeneFaelle,
    freigegebeneFaelle,
  });
};

export const config = { path: "/api/betreiber/wr4/status", lesegrenze: true };
