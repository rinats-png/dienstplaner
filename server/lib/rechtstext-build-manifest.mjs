/* ==========================================================================
   GEBAUTES RECHTSTEXT-INTEGRITÄTSMANIFEST (P0 Bereich D — Sperren 12 & 13)

   Kanonischer Build-Abdruck der ausgelieferten Rechtstexte unter rechtliches/*.md
   sowie von RECHTSTEXT_STAND (src/lib/rechtstext-stand.js) und RECHTSTEXTE_ANGEZEIGT
   (src/rechtstexte-anzeige.js).

   Zweck:
   1. Im Quellbaum/CI gleicht server/lib/rechtstext-integritaet.mjs dieses Manifest
      live gegen die tatsächlichen Dateien auf der Platte ab (jeder Drift sperrt
      fail-closed und bricht die Pflichtprüfungen).
   2. Im schlanken Laufzeitcontainer (/app), der rechtliches/ nicht als Rohordner
      mitführt, stellt dieses verifizierte Manifest die echten SHA-256-Prüfsummen
      und sämtliche offenen Platzhalter-Fundstellen bereit.

   WICHTIG (§ 4): Keine erfundenen Freigaben, keine Platzhalter-Hashes!
   ========================================================================== */

const tiefEinfrieren = (wert) => {
  if (wert && typeof wert === "object") {
    for (const v of Object.values(wert)) tiefEinfrieren(v);
    Object.freeze(wert);
  }
  return wert;
};

export const RECHTSTEXT_BUILD_MANIFEST = tiefEinfrieren({
  "revision": "R3.9",
  "pruefsummeAngezeigt": "d8e71235",
  "angezeigtSha256": "d8e71235cc56e52c9afe076a78735f98881cfa7619bd25f02eac7414a6f45bbc",
  "rechtstextStand": "R3.9-d8e71235",
  "angezeigt": [
    "impressum",
    "datenschutz"
  ],
  "pflichtEinwilligung": [
    "agb",
    "datenschutz"
  ],
  "pflichtUnterlagen": [
    "agb",
    "avv"
  ],
  "dokumente": {
    "impressum": {
      "id": "impressum",
      "datei": "rechtliches/impressum.md",
      "bytes": 3946,
      "sha256": "4c9927817bda1f52e770547a1b6a0530ff77bff4ef622dc2ca7fb157c4f884ce",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 6,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 32,
          "spalte": 61,
          "art": "OFFEN",
          "marke": "[OFFEN: Registerstand vor Veröffentlichung bestätigen und bei Eintragung hier Registergericht und Registernummer ergänzen.]"
        },
        {
          "zeile": 34,
          "spalte": 98,
          "art": "OFFEN",
          "marke": "[OFFEN: Nach Zuteilung hier die nach § 5 Abs. 1 Nr. 6 DDG anzugebende Umsatzsteuer-Identifikationsnummer oder Wirtschafts-Identifikationsnummer anhand des Bescheids ergänzen.]"
        },
        {
          "zeile": 56,
          "spalte": 3,
          "art": "OFFEN",
          "marke": "[OFFEN: Inhaber, Anschrift, Geschäftsbeginn und gegebenenfalls Zulassungs- oder Berufsangaben vor Veröffentlichung persönlich bestätigen.]"
        },
        {
          "zeile": 57,
          "spalte": 39,
          "art": "OFFEN",
          "marke": "[OFFEN: Erreichbarkeit der angegebenen Telefonnummer mit Datum und Ergebnis bestätigen.]"
        },
        {
          "zeile": 59,
          "spalte": 3,
          "art": "OFFEN",
          "marke": "[OFFEN: Anwendbarkeit von § 18 Abs. 2 MStV und § 36 VSBG sowie Pflichtangaben nach § 5 DDG für die freizugebende Fassung abschließend prüfen.]"
        }
      ]
    },
    "datenschutz": {
      "id": "datenschutz",
      "datei": "rechtliches/datenschutz.md",
      "bytes": 32062,
      "sha256": "47453ab0cae7f32d3b26ca359f4e3d3e41354e5e5ac796e2e961973bebbafa5d",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 3,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 36,
          "spalte": 513,
          "art": "OFFEN",
          "marke": "[OFFEN: vollständiges Logfeld-Inventar und Rotation des Reverse-Proxys]"
        },
        {
          "zeile": 96,
          "spalte": 885,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        }
      ]
    },
    "agb": {
      "id": "agb",
      "datei": "rechtliches/agb.md",
      "bytes": 23949,
      "sha256": "3c29e182c10da57650ca2a4c490d70d1d4bb2e14f4817cdc7c6cfc5321f9be30",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 1,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        }
      ]
    },
    "avv": {
      "id": "avv",
      "datei": "rechtliches/auftragsverarbeitung.md",
      "bytes": 35114,
      "sha256": "f690578c6170a317d48280fc43032236f08c49dbb6c2a5bd265036556a3a9e9a",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 8,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 93,
          "spalte": 977,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        },
        {
          "zeile": 141,
          "spalte": 736,
          "art": "OFFEN",
          "marke": "[OFFEN: Für Proxy, Container und Hoster je Ebene Felder einschließlich Roh-IP, Zugriffsrollen, Rotation und tatsächliche Löschfrist dokumentieren.]"
        },
        {
          "zeile": 147,
          "spalte": 463,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Verbindliche TOM-Nachweise für die gebuchten Dienste und den Geltungsbereich der Maßnahmen.]"
        },
        {
          "zeile": 165,
          "spalte": 553,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Genaue Speicher- und Replikatstandorte, Löschablauf, Vollständigkeit des Sicherungsumfangs und externe Wiederherstellungsprobe.]"
        },
        {
          "zeile": 193,
          "spalte": 219,
          "art": "OFFEN",
          "marke": "[OFFEN: Je Dienst tatsächliche Rollen, Speicher-, Log-, Support- und Replikatländer, Fernzugriffe, endgültige Löschung, Geltung von Ziffer 12.6 und Eignung für besondere Datenkategorien vom Anbieter belegen lassen.]"
        },
        {
          "zeile": 199,
          "spalte": 147,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Speicherstandorte einschließlich Replikaten]"
        },
        {
          "zeile": 201,
          "spalte": 197,
          "art": "OFFEN",
          "marke": "[OFFEN: Einsatz von Webmail für das betroffene Postfach vor Aufnahme in den konkreten Auftrag bestätigen.]"
        }
      ]
    },
    "vvz": {
      "id": "vvz",
      "datei": "rechtliches/verarbeitungsverzeichnis.md",
      "bytes": 18882,
      "sha256": "daac4182eb10247480ffecc486c440b0acc95ee133c27029db59ba6bdc7712f1",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 10,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 3,
          "spalte": 1121,
          "art": "OFFEN",
          "marke": "[OFFEN: …]"
        },
        {
          "zeile": 17,
          "spalte": 259,
          "art": "OFFEN",
          "marke": "[OFFEN: abschließende DSB-Pflichtprüfung]"
        },
        {
          "zeile": 37,
          "spalte": 98,
          "art": "OFFEN",
          "marke": "[OFFEN: Je Dienst tatsächliche Fernzugriffe, Konzernempfänger und Replikatländer aus dem IONOS-Vorgang ergänzen.]"
        },
        {
          "zeile": 38,
          "spalte": 169,
          "art": "OFFEN",
          "marke": "[OFFEN: Für Caddy, Container und Hoster Feldliste einschließlich Roh-IP, Rotation und tatsächliche Vorhaltezeit dokumentieren.]"
        },
        {
          "zeile": 60,
          "spalte": 142,
          "art": "OFFEN",
          "marke": "[OFFEN: Tatsächliche Nutzung des Webmailzugangs bestätigen.]"
        },
        {
          "zeile": 93,
          "spalte": 327,
          "art": "OFFEN",
          "marke": "[OFFEN: Vor erster Übermittlung beauftragte Stellen, Verträge und tatsächliche Zahlungswege je Dienst ergänzen.]"
        },
        {
          "zeile": 103,
          "spalte": 303,
          "art": "OFFEN",
          "marke": "[OFFEN: Speicherdauer je Nachweiszweck festlegen.]"
        },
        {
          "zeile": 106,
          "spalte": 52,
          "art": "OFFEN",
          "marke": "[OFFEN: Log-Aufbewahrung und Rotation inkl. cron.log nach OP-14 sowie Caddy-JSON-Protokolle siehe A1 / BE-04/BE-13 Nr. 12]"
        },
        {
          "zeile": 158,
          "spalte": 853,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        }
      ]
    }
  }
});
