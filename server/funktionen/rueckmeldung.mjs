import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { bestandLesen, bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { erfassungAn, loeschungenVermerken, raumFreigabe } from "../lib/loeschbuch.mjs";
import { heuteBerlin } from "../lib/zeiterfassung.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { eingaengeLesen, eingangAendern, EINGANG_TAGE } from "../lib/kontakt-eingang.mjs";
import { qaBetreiberRaum, qaRaumMandanten } from "../lib/qa-raum.mjs";
import { GRENZEN, STATUS, PHASEN_ROLLEN, pilotBeginn, phasenStand, meldungPruefen, eintragSicht,
  rueckmeldungenLesen, rueckmeldungenAendern, rueckmeldungenAlle,
  rueckmeldungenSicht } from "../lib/rueckmeldung.mjs";

/* ==========================================================================
   RÜCKMELDUNGEN UND SUPPORTANFRAGEN (Beschlüsse 106/107) — Ablage: lib/rueckmeldung.mjs

     GET  /api/rueckmeldungen    Person eines Pilotbetriebs: eigene Meldungen und Phasen · Betreiber: alle Betriebe
     POST /api/rueckmeldungen    { aktion: "melden", art, text, … } · { aktion: "loeschen", id }
                                 Betreiber: { aktion: "bearbeiten", raum, mandantId, id, status?, antwort? }

   Raum und Betrieb der Beschäftigten kommen nur aus der Sitzung; jede Person sieht nur ihre eigenen Meldungen, auch die
   Leitung. Ohne Pilot: GET { verfuegbar: false }, POST 404. Demo, Sicherung, Platzhalter und personenlose Zugänge: 403.
   Der Text einer Meldung steht nie im Protokoll.
   ========================================================================== */

const store = () => getStore({ name: "centric", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
const fehler = (status, code, text) => antwort({ fehler: text, code }, status);
const nichtGefunden = () => fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");

async function betreiberSicht(qaRaum = null) {
  const qaMandanten = qaRaum ? await qaRaumMandanten(store(), qaRaum) : null;
  const betriebe = [];
  for (const b of await rueckmeldungenAlle(store())) {
    /* FB6-03: Im QA-Modus sieht ein raumgebundener Betreiber ausschließlich seinen eigenen Raum und dessen Mandanten. */
    if (qaRaum && (b.raum !== qaRaum || !qaMandanten.has(String(b.mandantId)))) continue;
    /* S-4: ein noch nicht freigegebener Raum (nach einer Wiederherstellung) bleibt außen vor. */
    if (!(await raumFreigabe(store(), b.raum)).frei) continue;
    const gelesen = await bestandLesen(store(), b.raum).catch(() => null);
    const m = gelesen && gelesen.bestand && (gelesen.bestand.mandanten || []).find((x) => x && String(x.id) === String(b.mandantId));
    /* Ohne Personenkennung: Zur Auswertung reicht die Rolle. */
    betriebe.push({ raum: b.raum, mandantId: b.mandantId, betrieb: (m && m.name) || b.mandantId,
      eintraege: (m && Array.isArray(m.personen) ? rueckmeldungenSicht(b.eintraege, m.personen) : b.eintraege)
        .map((e) => ({ ...eintragSicht(e), rolle: e.rolle })) });
  }
  /* B2 (18.12.2026): Anfragen des Website-Formulars, die ohne Mailzustellung hier gelandet sind (lib/kontakt-eingang.mjs).
     FB6-03: Für raumgebundene QA-Betreiber ist der globale Website-Kontakteingang gesperrt. */
  const eingang = qaRaum ? { eintraege: [], fehler: false } : await eingaengeLesen(store());
  return antwort({ verfuegbar: true, betreiber: true, betriebe,
    kontakt: { eintraege: eingang.eintraege, fehler: eingang.fehler, tage: EINGANG_TAGE } });
}

export default async function rueckmeldungBehandeln(req) {
  if (req.method !== "GET" && req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
  if (req.method === "POST" && !herkunftErlaubt(req)) return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
  try {
    const s = (await arbeitssitzungLesen(req, { store: store() })).sitzung;
    if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
    const verboten = () => fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
    const betreiber = s.rolle === "betreiber";
    if (!sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true
      || (!betreiber && typeof s.person !== "string" && typeof s.person !== "number"))
      return verboten();

    let bestand = null;
    if (!betreiber) {
      /* S-4: nach einer Wiederherstellung erst die dokumentierten Löschungen anwenden (nur mit CENTRIC_LOESCHBUCH). */
      if (!(await raumFreigabe(store(), s.bestand)).frei) return fehler(503, "VORUEBERGEHEND", "Gerade nicht möglich. Bitte gleich noch einmal.");
      const gelesen = await bestandLesenStreng(store(), s.bestand);
      bestand = gelesen && gelesen.bestand;
    }
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!sitzungsRolleBekannt(rolle)) return verboten();

    let rumpf = null;
    if (req.method === "POST") {
      const b = await bremse("schreiben", kennungPerson(s));
      if (!b.frei) return zuVielAntwort(b.wartet);
      rumpf = await req.json().catch(() => null);
      if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
      if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
    }

    if (betreiber) {
      if (betreiberPflicht() && s.zweifaktor !== true) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      const qaRaum = qaBetreiberRaum(s);
      if (req.method === "GET") return betreiberSicht(qaRaum);
      return bearbeiten(s, rumpf, qaRaum);
    }

    const m = bestand ? eigenerMandant(bestand, { ...s, rolle }) : null;
    const heute = heuteBerlin();
    const beginn = m && m.id !== undefined && m.id !== null ? pilotBeginn(m, heute) : null;
    if (!beginn) return req.method === "GET" ? antwort({ verfuegbar: false }) : nichtGefunden();
    const eigene = (e) => String(e.personId) === String(s.person);
    const mitPhasen = PHASEN_ROLLEN.includes(rolle);

    if (req.method === "GET") {
      const alle = await rueckmeldungenLesen(store(), s.bestand, m.id);
      return antwort({ verfuegbar: true, ...(mitPhasen ? phasenStand(beginn, heute, alle, s.person) : { phasen: [], faellig: null }),
        eintraege: alle.filter(eigene).map(eintragSicht) });
    }

    if (rumpf.aktion === "loeschen") {
      let weg = false;
      await rueckmeldungenAendern(store(), s.bestand, m.id, (vorher) => {
        const neu = vorher.filter((e) => !(e.id === rumpf.id && eigene(e)));
        weg = neu.length !== vorher.length;
        return weg ? neu : null;
      });
      if (!weg) return nichtGefunden();
      /* Fürs Löschbuch: kommt eine ältere Sicherung zurück, bleibt die Meldung gelöscht. */
      if (erfassungAn()) await loeschungenVermerken(store(), [{ art: "rueckmeldung", raum: s.bestand, mandantId: String(m.id), eintragId: rumpf.id }]);
      return antwort({ ok: true });
    }
    if (rumpf.aktion !== "melden") return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");

    const p = meldungPruefen(rumpf);
    if (!p.ok) return fehler(400, "EINGABE", p.text);
    const phase = p.werte.art === "phase";
    if (phase && !mitPhasen) return verboten();
    const eintrag = { id: randomBytes(12).toString("hex"), am: new Date().toISOString(), personId: s.person, rolle, status: "offen",
      ...p.werte, ...(phase ? { pilotSeit: beginn } : {}) };
    let absage = null;
    await rueckmeldungenAendern(store(), s.bestand, m.id, (vorher) => {
      if (phase) {
        const stand = phasenStand(beginn, heute, vorher, s.person).phasen.find((x) => x.id === eintrag.phase);
        if (!stand.erreicht) absage = fehler(422, "NOCH_NICHT", "Dieser Zeitpunkt ist noch nicht erreicht.");
        else if (stand.abgegeben) absage = fehler(409, "BEREITS_ABGEGEBEN", "Diese Rückmeldung hast du schon abgegeben.");
      } else if (vorher.filter((e) => eigene(e) && e.art !== "phase" && e.status !== "erledigt").length >= GRENZEN.jePersonOffen) {
        absage = fehler(422, "ZU_VIELE_OFFEN", "Du hast schon viele offene Meldungen. Bitte warte auf eine Antwort.");
      }
      if (!absage && vorher.length >= GRENZEN.jeBetrieb) absage = fehler(422, "ABLAGE_VOLL", "Gerade kann nichts gespeichert werden. Bitte schreib uns per E-Mail.");
      return absage ? null : [...vorher, eintrag];
    });
    if (absage) return absage;
    await protokoll("rueckmeldung", kennungPerson(s), "gespeichert", phase ? eintrag.phase : eintrag.art);
    return antwort({ ok: true, eintrag: eintragSicht(eintrag) }, 201);
  } catch (e) {
    if (voruebergehend(e)) return fehler(503, "VORUEBERGEHEND", "Gerade nicht möglich. Bitte gleich noch einmal.");
    throw e;
  }
}

async function betreiberSchreibFaktorPruefen(s, code, aktionHinweis) {
  const faktor = await betreiberFaktorFrisch({ store: store(), k: kennungPerson(s), sitzung: s, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (betreiberPflicht() && (!faktor || faktor.aktiv !== true)) {
    return antwort({
      fehler: `${aktionHinweis} braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.`,
      zweifaktor: "einrichten",
    }, 403);
  }
  return null;
}

/** Betreiber: Status setzen und antworten. Raum und Betrieb müssen zu einer vorhandenen Meldung passen. */
async function bearbeiten(s, r, qaRaum = null) {
  /* Eingang des Kontaktformulars: erledigt setzen oder löschen. Nur der Betreiber, nur über die Kennung eines Eintrags.
     FB6-03: Für raumgebundene QA-Betreiber gesperrt (globaler Eingang ohne Raumbezug). */
  if (r.aktion === "kontakt") {
    if (qaRaum) return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
    if (typeof r.id !== "string" || (r.loeschen !== true && r.status !== "erledigt" && r.status !== "neu"))
      return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
    const faktorFehler = await betreiberSchreibFaktorPruefen(s, r.zweifaktor, "Die Bearbeitung des Kontakteingangs");
    if (faktorFehler) return faktorFehler;
    if (!(await eingangAendern(store(), { id: r.id, status: r.status, loeschen: r.loeschen === true }))) return nichtGefunden();
    await protokoll("rueckmeldung", kennungPerson(s), "kontakt", r.loeschen === true ? "geloescht" : r.status);
    return antwort({ ok: true });
  }
  if (r.aktion !== "bearbeiten" || typeof r.raum !== "string" || typeof r.mandantId !== "string" || typeof r.id !== "string")
    return fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage ist ungültig.");
  if (qaRaum) {
    if (r.raum !== qaRaum) return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
    const qaMandanten = await qaRaumMandanten(store(), qaRaum);
    if (!qaMandanten.has(r.mandantId)) return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
  }
  if (r.status !== undefined && !STATUS.includes(r.status)) return fehler(400, "EINGABE", "Unbekannter Status.");
  const text = r.antwort === undefined ? undefined : typeof r.antwort === "string" ? r.antwort.trim() : null;
  if (text === null || (text && text.length > GRENZEN.antwort)) return fehler(400, "EINGABE", `Die Antwort darf höchstens ${GRENZEN.antwort} Zeichen haben.`);
  const faktorFehler = await betreiberSchreibFaktorPruefen(s, r.zweifaktor, "Die Bearbeitung der Rückmeldung");
  if (faktorFehler) return faktorFehler;
  /* Nur über die aufgelisteten Ablagen: Ein frei gewählter Raum erzeugt weder Schlüssel noch Sperre. */
  const ziel = (await rueckmeldungenAlle(store())).find((b) => b.raum === r.raum && String(b.mandantId) === r.mandantId);
  if (!ziel) return nichtGefunden();
  /* S-4: ein noch nicht freigegebener Raum (nach einer Wiederherstellung) bleibt wie in betreiberSicht außen vor. */
  if (!(await raumFreigabe(store(), ziel.raum)).frei) return fehler(503, "VORUEBERGEHEND", "Gerade nicht möglich. Bitte gleich noch einmal.");
  let geaendert = false;
  await rueckmeldungenAendern(store(), ziel.raum, ziel.mandantId, (vorher) => {
    const neu = vorher.map((e) => {
      if (e.id !== r.id) return e;
      geaendert = true;
      return { ...e, ...(r.status ? { status: r.status } : {}), ...(text ? { antwort: text, antwortAm: new Date().toISOString() } : {}) };
    });
    return geaendert ? neu : null;
  });
  if (!geaendert) return nichtGefunden();
  await protokoll("rueckmeldung", kennungPerson(s), "bearbeitet", r.status || "Antwort");
  return antwort({ ok: true });
}

export const config = { path: "/api/rueckmeldungen", rumpfMax: 8 * 1024, lesegrenze: true };
