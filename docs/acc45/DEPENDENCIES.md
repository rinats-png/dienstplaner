# ACC45 – Abhängigkeiten und kritische Pfade

Erzeugt von `werkzeug/acc45-backlog.mjs` aus `docs/acc45/work-packages.json` (nicht von Hand ändern).

**Kritischer Pfad gemeinsam** (offener Entwicklungsaufwand, ohne extern): WP-I4 → WP-I7 → WP-I8 → WP-I9 → WP-I34 → WP-I37 = **39–69 PT**
**Ohne Intelligence:** WP-23 = **21–36 PT**
**Offener Entwicklungsaufwand:** 374,03–652,8 PT in 174 Paketen (zuzüglich 34 externe Abnahmen/Entscheidungen)

WP-09 ist nur Livegang-Reihenfolge und zählt im Pfad nicht als Abhängigkeit. Der Graph zeigt nur offene Pakete.

```mermaid
flowchart LR
  subgraph acc45[ACC45]
    WP_09["WP-09<br/>BLOCKED"]
    WP_15["WP-15<br/>REVIEW"]
    WP_16["WP-16<br/>REVIEW"]
    WP_19["WP-19<br/>IN_PROGRESS"]
    WP_21["WP-21<br/>BLOCKED"]
    WP_23["WP-23<br/>IN_PROGRESS"]
    WP_30["WP-30<br/>BLOCKED"]
    WP_34["WP-34<br/>BLOCKED"]
    WP_36["WP-36<br/>BLOCKED"]
    WP_40["WP-40<br/>IN_PROGRESS"]
    WP_42["WP-42<br/>BLOCKED"]
    WP_44["WP-44<br/>BLOCKED"]
    WP_16c["WP-16c<br/>REVIEW"]
    WP_42a["WP-42a<br/>BLOCKED"]
    WP_48["WP-48<br/>IN_PROGRESS"]
    SI_P6b["SI-P6b<br/>BLOCKED"]
    WP_42R1["WP-42R1<br/>BLOCKED"]
    WP_42R2["WP-42R2<br/>BLOCKED"]
    IMP_6["IMP-6<br/>IN_PROGRESS"]
    IMP_7["IMP-7<br/>BLOCKED"]
    IMP_8["IMP-8<br/>IN_PROGRESS"]
    OPT_2["OPT-2<br/>BLOCKED"]
    OPT_4["OPT-4<br/>BLOCKED"]
    WR_4["WR-4<br/>BLOCKED"]
    WR_5["WR-5<br/>BLOCKED"]
    WR_7["WR-7<br/>BLOCKED"]
    WR_8["WR-8<br/>BLOCKED"]
    WR_9["WR-9<br/>BLOCKED"]
    WR_BETREIBER["WR-BETREIBER<br/>BLOCKED"]
    WP_19_B6["WP-19-B6<br/>BLOCKED"]
    WP_48_GB["WP-48-GB<br/>IN_PROGRESS"]
    WP_ST1["WP-ST1<br/>BLOCKED"]
    ABN_A2["ABN-A2<br/>BLOCKED"]
    ABN_A3["ABN-A3<br/>BLOCKED"]
    ABN_S2["ABN-S2<br/>BLOCKED"]
    ABN_C1["ABN-C1<br/>BLOCKED"]
    WP_ZEIT["WP-ZEIT<br/>IN_PROGRESS"]
    BE_3["BE-3<br/>BLOCKED"]
    REL_0c["REL-0c<br/>BLOCKED"]
    WEBSITE_W4["WEBSITE-W4<br/>BLOCKED"]
    WEBSITE_W3b["WEBSITE-W3b<br/>READY"]
    WEBSITE_W5["WEBSITE-W5<br/>BLOCKED"]
    WEBSITE_W6["WEBSITE-W6<br/>BLOCKED"]
    ABN_A2_Folge["ABN-A2-Folge<br/>BLOCKED"]
    ABN_S2_b["ABN-S2-b<br/>BLOCKED"]
    ABN_S2_de["ABN-S2-de<br/>READY"]
    ABN_S2_H["ABN-S2-H<br/>READY"]
    MODINERT_L3["MODINERT-L3<br/>READY"]
    SSOT_UK1["SSOT-UK1<br/>BLOCKED"]
    SSOT_UK2["SSOT-UK2<br/>BLOCKED"]
    RC_WECHSEL["RC-WECHSEL<br/>BLOCKED"]
    K4_P2["K4-P2<br/>REVIEW"]
    K4_P5["K4-P5<br/>BLOCKED"]
    K4_P6["K4-P6<br/>BLOCKED"]
    K4_P8["K4-P8<br/>BLOCKED"]
    WEBSITE_W7["WEBSITE-W7<br/>BLOCKED"]
    WEBSITE_W8["WEBSITE-W8<br/>BLOCKED"]
    WEBSITE_W8_1["WEBSITE-W8-1<br/>BLOCKED"]
    W225["W225<br/>IN_PROGRESS"]
    W225_LIEFERUNG["W225-LIEFERUNG<br/>BLOCKED"]
    W227["W227<br/>REVIEW"]
    W227_BETRIEB["W227-BETRIEB<br/>BLOCKED"]
    W226["W226<br/>REVIEW"]
    E_DEPLOY_1["E-DEPLOY-1<br/>IN_PROGRESS"]
    E_DEPLOY_3["E-DEPLOY-3<br/>BLOCKED"]
    MODULPRUEFUNG_AUTO["MODULPRUEFUNG-AUTO<br/>READY"]
    BETREIBERSITZUNG["BETREIBERSITZUNG<br/>BLOCKED"]
    E8_ABNAHME["E8-ABNAHME<br/>BLOCKED"]
    W204_LIEFERUNG["W204-LIEFERUNG<br/>BLOCKED"]
    VARIANTE_C["VARIANTE-C<br/>BLOCKED"]
    W218["W218<br/>REVIEW"]
    W219["W219<br/>REVIEW"]
    W228["W228<br/>REVIEW"]
    W223["W223<br/>REVIEW"]
    W220["W220<br/>REVIEW"]
    W221["W221<br/>REVIEW"]
    WP48_9_MATRIX["WP48-9-MATRIX<br/>BLOCKED"]
    N04_UI["N04-UI<br/>READY"]
    E7W_LISTE["E7W-LISTE<br/>READY"]
    N14_REST["N14-REST<br/>BLOCKED"]
    WP40_TEXTABSTAND["WP40-TEXTABSTAND<br/>READY"]
    DOKU_NACHZUG["DOKU-NACHZUG<br/>READY"]
    N13_ENTLASTUNG["N13-ENTLASTUNG<br/>BLOCKED"]
    AKTIVIERUNGEN["AKTIVIERUNGEN<br/>BLOCKED"]
    EXTERNE_PRUEFUNG["EXTERNE-PRUEFUNG<br/>BLOCKED"]
    N08C_EINSAETZE["N08C-EINSAETZE<br/>BLOCKED"]
    A_AUSLEGUNG["A-AUSLEGUNG<br/>BLOCKED"]
    MEHRSCHICHTIG_BETREIBER["MEHRSCHICHTIG-BETREIBER<br/>BLOCKED"]
    P2_38["P2-38<br/>BLOCKED"]
    BETREIBER_NACHWEISE["BETREIBER-NACHWEISE<br/>BLOCKED"]
    W233["W233<br/>REVIEW"]
    W234["W234<br/>IN_PROGRESS"]
    W230["W230<br/>REVIEW"]
    W231["W231<br/>REVIEW"]
    W232["W232<br/>REVIEW"]
  end
  subgraph wp19[WP-19-Module]
    WP_19_1["WP-19.1<br/>IN_PROGRESS"]
    WP_19_2["WP-19.2<br/>BLOCKED"]
    WP_19_3["WP-19.3<br/>BLOCKED"]
    WP_19_4["WP-19.4<br/>BLOCKED"]
    WP_19_5["WP-19.5<br/>BLOCKED"]
    WP_19_6["WP-19.6<br/>BLOCKED"]
    WP_19_7["WP-19.7<br/>BLOCKED"]
    WP_19_8["WP-19.8<br/>BLOCKED"]
    WP_19_9["WP-19.9<br/>BLOCKED"]
    WP_19_10["WP-19.10<br/>BLOCKED"]
    WP_19_11["WP-19.11<br/>BLOCKED"]
    WP_19_12["WP-19.12<br/>BLOCKED"]
    WP_19_13["WP-19.13<br/>IN_PROGRESS"]
    WP_19_R["WP-19.R<br/>BLOCKED"]
  end
  subgraph intelligence[Intelligence]
    WP_I1["WP-I1<br/>BLOCKED"]
    WP_I4["WP-I4<br/>IN_PROGRESS"]
    WP_I7["WP-I7<br/>IN_PROGRESS"]
    WP_I8["WP-I8<br/>BLOCKED"]
    WP_I9["WP-I9<br/>BLOCKED"]
    WP_I16["WP-I16<br/>IN_PROGRESS"]
    WP_I18["WP-I18<br/>BLOCKED"]
    WP_I19["WP-I19<br/>IN_PROGRESS"]
    WP_I20["WP-I20<br/>IN_PROGRESS"]
    WP_I21["WP-I21<br/>BLOCKED"]
    WP_I22["WP-I22<br/>BLOCKED"]
    WP_I23["WP-I23<br/>BLOCKED"]
    WP_I24["WP-I24<br/>IN_PROGRESS"]
    WP_I25["WP-I25<br/>BLOCKED"]
    WP_I26["WP-I26<br/>BLOCKED"]
    WP_I27["WP-I27<br/>BLOCKED"]
    WP_I28["WP-I28<br/>BLOCKED"]
    WP_I29["WP-I29<br/>IN_PROGRESS"]
    WP_I30["WP-I30<br/>IN_PROGRESS"]
    WP_I31["WP-I31<br/>IN_PROGRESS"]
    WP_I32["WP-I32<br/>BLOCKED"]
    WP_I33["WP-I33<br/>BLOCKED"]
    WP_I34["WP-I34<br/>BLOCKED"]
    WP_I36["WP-I36<br/>BLOCKED"]
    WP_I37["WP-I37<br/>BLOCKED"]
  end
  subgraph folge[Folgepakete]
    WP_14c["WP-14c<br/>REVIEW"]
    WP_16b["WP-16b<br/>REVIEW"]
    WP_24b["WP-24b<br/>BLOCKED"]
    WP_28b["WP-28b<br/>IN_PROGRESS"]
    WP_07b["WP-07b<br/>REVIEW"]
    WP_PILOT["WP-PILOT<br/>IN_PROGRESS"]
    RB_P217["RB-P217<br/>BLOCKED"]
    V4_1["V4-1<br/>IN_PROGRESS"]
    V4_3["V4-3<br/>BLOCKED"]
    V4_3a["V4-3a<br/>REVIEW"]
    V4_3b["V4-3b<br/>IN_PROGRESS"]
    V4_3c["V4-3c<br/>BLOCKED"]
    V4_3d["V4-3d<br/>BLOCKED"]
    V4_4["V4-4<br/>IN_PROGRESS"]
    V4_5["V4-5<br/>BLOCKED"]
    V4_6["V4-6<br/>BLOCKED"]
    DEP_1["DEP-1<br/>REVIEW"]
    DEP_2["DEP-2<br/>REVIEW"]
    DEP_3["DEP-3<br/>BLOCKED"]
    DEP_4["DEP-4<br/>BLOCKED"]
    REL_2["REL-2<br/>BLOCKED"]
    REL_3["REL-3<br/>BLOCKED"]
    REL_4["REL-4<br/>BLOCKED"]
    RST_1["RST-1<br/>REVIEW"]
    RST_2["RST-2<br/>REVIEW"]
    RST_3["RST-3<br/>READY"]
    RST_4["RST-4<br/>BLOCKED"]
    RST_5["RST-5<br/>REVIEW"]
    RST_6["RST-6<br/>BLOCKED"]
    RST_8["RST-8<br/>BLOCKED"]
    RST_9["RST-9<br/>READY"]
    FREIGABE_S2["FREIGABE-S2<br/>READY"]
    GATE_EW3["GATE-EW3<br/>BLOCKED"]
    GATE_EW6["GATE-EW6<br/>BLOCKED"]
    GATE_DEPLOY_DIGEST["GATE-DEPLOY-DIGEST<br/>BLOCKED"]
    GATE_RUECKHALT_AU6["GATE-RUECKHALT-AU6<br/>BLOCKED"]
    GATE_VPS_SIGNATUR["GATE-VPS-SIGNATUR<br/>BLOCKED"]
    K4_P1["K4-P1<br/>BLOCKED"]
    V4_4c["V4-4c<br/>BLOCKED"]
    V4_4d["V4-4d<br/>BLOCKED"]
  end
  subgraph extern[Extern/Entscheidungen]
    E_1["E-1<br/>BLOCKED"]
    E_2["E-2<br/>BLOCKED"]
    E_3["E-3<br/>BLOCKED"]
    E_4["E-4<br/>BLOCKED"]
    E_5["E-5<br/>BLOCKED"]
    E_6["E-6<br/>BLOCKED"]
    E_7["E-7<br/>READY"]
    E_8["E-8<br/>READY"]
    E_9["E-9<br/>READY"]
    E_10["E-10<br/>READY"]
    E_11["E-11<br/>READY"]
    E_12["E-12<br/>READY"]
    E_13["E-13<br/>READY"]
    E_14["E-14<br/>BLOCKED"]
    E_15["E-15<br/>READY"]
    E_16["E-16<br/>READY"]
    E_17a["E-17a<br/>READY"]
    E_17["E-17<br/>BLOCKED"]
    E_18["E-18<br/>BLOCKED"]
    E_19["E-19<br/>READY"]
    E_20["E-20<br/>BLOCKED"]
    E_21["E-21<br/>READY"]
    E_22["E-22<br/>READY"]
    E_23["E-23<br/>BLOCKED"]
    E_24["E-24<br/>BLOCKED"]
    E_24i["E-24i<br/>BLOCKED"]
    E_25["E-25<br/>BLOCKED"]
    E_26["E-26<br/>BLOCKED"]
    E_27["E-27<br/>BLOCKED"]
    E_28["E-28<br/>BLOCKED"]
    E_29["E-29<br/>BLOCKED"]
    E_30["E-30<br/>READY"]
    E_31["E-31<br/>READY"]
    E_32["E-32<br/>READY"]
  end
  WP_19_13 --> WP_19
  E_9 --> WP_30
  E_32 --> WP_36
  WP_42a --> WP_42
  E_1 --> WP_42
  E_2 --> WP_42
  E_3 --> WP_42
  E_4 --> WP_42
  E_5 --> WP_42
  E_6 --> WP_42
  E_7 --> WP_42
  E_8 --> WP_42
  E_11 --> WP_42
  E_12 --> WP_42
  E_13 --> WP_42
  E_14 --> WP_42
  E_15 --> WP_42
  E_17 --> WP_42
  E_18 --> WP_42
  E_21 --> WP_42
  E_22 --> WP_42
  E_9 --> WP_42
  E_10 --> WP_42
  E_29 --> WP_42
  E_30 --> WP_42
  E_32 --> WP_42
  E_15 --> WP_44
  WP_16 --> WP_16c
  WP_15 --> WP_42a
  WP_16 --> WP_42a
  WP_19 --> WP_42a
  WP_21 --> WP_42a
  WP_40 --> WP_42a
  WP_44 --> WP_42a
  WP_14c --> WP_42a
  WP_16b --> WP_42a
  WP_24b --> WP_42a
  WP_28b --> WP_42a
  WP_07b --> WP_42a
  WP_16c --> WP_42a
  WP_30 --> WP_42a
  WP_16 --> WP_48
  WP_16 --> WP_14c
  WP_16 --> WP_16b
  E_21 --> WP_24b
  WP_16 --> WP_07b
  WP_19_1 --> WP_19_2
  WP_19_1 --> WP_19_3
  WP_19_2 --> WP_19_3
  WP_16 --> WP_19_3
  WP_19_4 --> WP_19_5
  WP_16 --> WP_19_6
  WP_19_7 --> WP_19_6
  WP_16 --> WP_19_7
  WP_19_4 --> WP_19_8
  WP_19_4 --> WP_19_9
  WP_19_8 --> WP_19_9
  WP_19_10 --> WP_19_11
  WP_19_1 --> WP_19_13
  WP_19_2 --> WP_19_13
  WP_19_3 --> WP_19_13
  WP_19_4 --> WP_19_13
  WP_19_5 --> WP_19_13
  WP_19_6 --> WP_19_13
  WP_19_7 --> WP_19_13
  WP_19_8 --> WP_19_13
  WP_19_9 --> WP_19_13
  WP_19_10 --> WP_19_13
  WP_19_11 --> WP_19_13
  WP_19_12 --> WP_19_13
  E_21 --> WP_I1
  WP_I7 --> WP_I8
  WP_I7 --> WP_I9
  WP_I8 --> WP_I9
  E_25 --> WP_I18
  WP_I19 --> WP_I21
  WP_I20 --> WP_I21
  E_24i --> WP_I21
  WP_I4 --> WP_I25
  WP_I8 --> WP_I26
  WP_I19 --> WP_I27
  WP_I16 --> WP_I27
  E_25 --> WP_I27
  E_26 --> WP_I27
  WP_I19 --> WP_I28
  WP_I28 --> WP_I32
  WP_I28 --> WP_I33
  WP_I8 --> WP_I34
  WP_I9 --> WP_I34
  E_27 --> WP_I34
  WP_I9 --> WP_I36
  WP_I16 --> WP_I36
  WP_I1 --> WP_I37
  WP_I4 --> WP_I37
  WP_I7 --> WP_I37
  WP_I8 --> WP_I37
  WP_I9 --> WP_I37
  WP_I16 --> WP_I37
  WP_I18 --> WP_I37
  WP_I19 --> WP_I37
  WP_I20 --> WP_I37
  WP_I21 --> WP_I37
  WP_I22 --> WP_I37
  WP_I23 --> WP_I37
  WP_I24 --> WP_I37
  WP_I25 --> WP_I37
  WP_I26 --> WP_I37
  WP_I27 --> WP_I37
  WP_I28 --> WP_I37
  WP_I29 --> WP_I37
  WP_I30 --> WP_I37
  WP_I31 --> WP_I37
  WP_I32 --> WP_I37
  WP_I33 --> WP_I37
  WP_I34 --> WP_I37
  WP_I36 --> WP_I37
  E_28 --> WP_I37
  E_24i --> WP_I37
  WP_42a --> E_1
  E_16 --> E_1
  E_1 --> E_2
  E_1 --> E_3
  E_1 --> E_4
  E_1 --> E_5
  E_1 --> E_6
  E_13 --> E_14
  E_1 --> E_17
  E_17a --> E_17
  WP_36 --> E_18
  WP_42 --> E_23
  E_23 --> E_24
  E_31 --> E_24
  E_24 --> E_24i
  WP_16c --> E_29
  WP_19_4 --> WP_19_R
  E_19 --> WP_PILOT
  WP_16 --> WP_42R1
  WP_16c --> WP_42R1
  WP_07b --> WP_42R1
  WP_44 --> WP_42R1
  WP_42R1 --> WP_42R2
  WP_19_R --> WP_42R2
  WP_21 --> WP_42R2
  WP_15 --> WP_42R2
  WP_30 --> WP_42R2
  SI_P6b --> WP_42R2
  WP_40 --> WP_42R2
  WP_14c --> WP_42R2
  WP_16b --> WP_42R2
  WP_24b --> WP_42R2
  ABN_S2_b --> WP_42R2
  IMP_6 --> IMP_7
  WR_5 --> WR_7
  WR_7 --> WR_8
  OPT_4 --> WR_9
  WR_4 --> WR_BETREIBER
  V4_1 --> V4_3
  WP_40 --> V4_3
  WP_48_GB --> V4_3
  V4_3a --> V4_3b
  V4_3a --> V4_3c
  WP_40 --> V4_3c
  V4_3b --> V4_3d
  V4_1 --> V4_4
  V4_3 --> V4_6
  V4_4 --> V4_6
  V4_3a --> V4_6
  V4_3b --> V4_6
  V4_3c --> V4_6
  REL_3 --> REL_4
  E_7 --> REL_4
  E_8 --> REL_4
  RST_2 --> RST_4
  RST_5 --> RST_6
  REL_2 --> RST_6
  WEBSITE_W3b --> WEBSITE_W4
  GATE_EW3 --> GATE_EW6
  ABN_A2 --> ABN_A2_Folge
  ABN_S2 --> ABN_S2_b
  SSOT_UK1 --> SSOT_UK2
  GATE_EW3 --> RC_WECHSEL
  RST_5 --> RC_WECHSEL
  K4_P1 --> K4_P5
  K4_P1 --> K4_P6
  WEBSITE_W4 --> WEBSITE_W7
  V4_4 --> V4_4c
  W225 --> W225_LIEFERUNG
  W233 --> W227
  W227 --> W227_BETRIEB
  W233 --> W227_BETRIEB
  E_DEPLOY_1 --> E_DEPLOY_3
  E_DEPLOY_1 --> BETREIBERSITZUNG
  MODULPRUEFUNG_AUTO --> BETREIBERSITZUNG
  E8_ABNAHME --> W204_LIEFERUNG
  W204_LIEFERUNG --> VARIANTE_C
  W228 --> VARIANTE_C
  WP48_9_MATRIX --> VARIANTE_C
  W218 --> W228
  W219 --> W228
  W218 --> WP48_9_MATRIX
  W219 --> WP48_9_MATRIX
  W228 --> N14_REST
```

| Paket | Strang | Prio | PT | Rest-PT | hängt ab von | Konfliktzonen | Modell | Status |
|---|---|---|---|---|---|---|---|---|
| WP-01 | acc45 | P0 | 1–1,5 | 0 | – | – | sonnet | DONE |
| WP-02 | acc45 | P0 | 2,5–3,5 | 0 | – | – | opus | INTEGRATED |
| WP-03 | acc45 | P0 | 1,5–2,5 | 0 | – | – | sonnet | INTEGRATED |
| WP-04 | acc45 | P0 | 3,5–5 | 0 | – | – | sonnet | INTEGRATED |
| WP-05 | acc45 | P0 | 3–4,5 | 0 | WP-04, WP-30 | – | sonnet | INTEGRATED |
| WP-06 | acc45 | P0 | 4–5,5 | 0 | WP-02 | – | opus | INTEGRATED |
| WP-07 | acc45 | P0 | 7–9,5 | 0 | WP-02, WP-06, WP-17 | – | opus | INTEGRATED |
| WP-08 | acc45 | P0 | 0,5–1 | 0 | – | – | sonnet | DONE |
| WP-09 | acc45 | P1 | 2–3 | 0,5–1 | WP-02 | – | opus | BLOCKED |
| WP-10 | acc45 | P1 | 6–8,5 | 0 | WP-09 | – | opus | INTEGRATED |
| WP-11 | acc45 | P1 | 4–5,5 | 0 | WP-10 | – | opus | INTEGRATED |
| WP-12 | acc45 | P1 | 2–3 | 0 | WP-11 | – | sonnet | INTEGRATED |
| WP-13 | acc45 | P1 | 3–4,5 | 0 | WP-06 | – | sonnet | INTEGRATED |
| WP-14 | acc45 | P1 | 6–8,5 | 0 | WP-06 | – | opus | INTEGRATED |
| WP-15 | acc45 | P1 | 3–4,5 | 0,6–0,9 | WP-14 | App.jsx, daten.mjs | opus | REVIEW |
| WP-16 | acc45 | P1 | 5–7 | 0,5–1,5 | WP-06, WP-14 | App.jsx, daten.mjs, stempelintegritaet.mjs, package.json | opus | REVIEW |
| WP-17 | acc45 | P1 | 2–3 | 0 | WP-02 | – | opus | INTEGRATED |
| WP-18 | acc45 | P1 | 6–8,5 | 0 | SI-P4 | App.jsx, rechte.mjs, daten.mjs | opus | INTEGRATED |
| WP-19 | acc45 | P1 | 0 | 0 | WP-11, WP-22, WP-19.13 | – | siehe WP-19.x | IN_PROGRESS |
| WP-20 | acc45 | P1 | 6–8,5 | 0 | WP-06 | – | sonnet | INTEGRATED |
| WP-21 | acc45 | P1 | 10–13,5 | 10–13,5 | WP-12, WP-39 | App.jsx | sonnet | BLOCKED |
| WP-22 | acc45 | P2 | 6–8,5 | 0 | WP-11 | – | opus | INTEGRATED |
| WP-23 | acc45 | P2 | 22–37,5 | 21–36 | WP-43 | – | opus | IN_PROGRESS |
| WP-24 | acc45 | P2 | 2–3 | 0 | WP-43 | – | opus | INTEGRATED |
| WP-25 | acc45 | P2 | 2–3 | 0 | WP-43 | – | sonnet | INTEGRATED |
| WP-26 | acc45 | P2 | 4–5,5 | 0 | WP-09 | – | opus | INTEGRATED |
| WP-27 | acc45 | P2 | 4–5,5 | 0 | WP-43 | – | opus | INTEGRATED |
| WP-28 | acc45 | P2 | 3–4,5 | 0 | WP-02, WP-17 | – | sonnet | INTEGRATED |
| WP-29 | acc45 | P2 | 3–4,5 | 0 | WP-20 | – | sonnet | INTEGRATED |
| WP-30 | acc45 | P2 | 2–3 | 2–3 | E-9 | – | sonnet | BLOCKED |
| WP-31 | acc45 | P2 | 4–5,5 | 0 | WP-03 | – | sonnet | INTEGRATED |
| WP-32 | acc45 | P2 | 3–4,5 | 0 | – | – | sonnet | INTEGRATED |
| WP-33 | acc45 | P2 | 5–7 | 0 | – | package.json | sonnet | INTEGRATED |
| WP-34 | acc45 | P2 | 1–1,5 | 1–1,5 | WP-09 | – | sonnet | BLOCKED |
| WP-35 | acc45 | P3 | 2–3 | 0 | WP-39 | App.jsx | sonnet | INTEGRATED |
| WP-36 | acc45 | P3 | 1–1,5 | 1–1,5 | E-32 | – | sonnet | BLOCKED |
| WP-37 | acc45 | P3 | 1,5–2,5 | 0 | WP-43 | – | sonnet | INTEGRATED |
| WP-38 | acc45 | P3 | 2–3 | 0 | WP-12 | App.jsx | sonnet | INTEGRATED |
| WP-39 | acc45 | P3 | 4–5,5 | 0 | WP-12 | App.jsx | sonnet | INTEGRATED |
| WP-40 | acc45 | P3 | 3–4,5 | 1,5–2,25 | WP-39 | App.jsx | sonnet | IN_PROGRESS |
| WP-41 | acc45 | P3 | 2–3 | 0 | WP-04, WP-05, WP-31 | – | sonnet | INTEGRATED |
| WP-42 | acc45 | P1 | 3–4,5 | 3–4,5 | WP-42a, E-1, E-2, E-3, E-4, E-5, E-6, E-7, E-8, E-11, E-12, E-13, E-14, E-15, E-17, E-18, E-21, E-22, E-9, E-10, E-29, E-30, E-32 | – | opus | BLOCKED |
| WP-43 | acc45 | P0 | 2–3 | 0 | WP-09 | – | opus | INTEGRATED |
| WP-45 | acc45 | P0 | 2–3 | 0 | WP-02 | – | opus | INTEGRATED |
| WP-46 | acc45 | P0 | 1–1,5 | 0 | WP-02 | – | opus | INTEGRATED |
| WP-47 | acc45 | P0 | 1–1,5 | 0 | WP-46 | – | opus | INTEGRATED |
| WP-44 | acc45 | P0 | 0,5–1 | 0,5–1 | E-15 | – | opus | BLOCKED |
| WP-16c | acc45 | P0 | 6–10 | 1,2–2 | WP-16 | App.jsx, daten.mjs, stempelintegritaet.mjs | opus | REVIEW |
| WP-32d | acc45 | P0 | 1–2 | 0 | WP-32 | – | opus | INTEGRATED |
| WP-42a | acc45 | P1 | 1–2 | 1–2 | WP-07, WP-09, WP-12, WP-15, WP-16, WP-19, WP-21, WP-33, WP-35, WP-38, WP-39, WP-40, WP-41, WP-43, WP-44, WP-45, WP-46, WP-14c, WP-27c, WP-47b, WP-16b, WP-24b, WP-28b, WP-07b, WP-S1, WP-16c, WP-32d, WP-30 | – | opus | BLOCKED |
| WP-48 | acc45 | P0 | 16–26 | 8–13 | WP-16 | daten.mjs, rechte.mjs, App.jsx, stempelintegritaet.mjs | opus | IN_PROGRESS |
| WP-14c | folge | P1 | 3–5 | 0,6–1 | WP-14, WP-16 | App.jsx, daten.mjs | opus | REVIEW |
| WP-27c | folge | P2 | 1,5–3 | 0 | WP-27 | – | opus | INTEGRATED |
| WP-47b | folge | P2 | 2–4 | 0 | WP-47, WP-24 | daten.mjs | opus | INTEGRATED |
| WP-16b | folge | P2 | 0,5–1,5 | 0,1–0,3 | WP-16 | daten.mjs | opus | REVIEW |
| WP-24b | folge | P2 | 1,5–3 | 1,5–3 | WP-24, E-21 | – | opus | BLOCKED |
| WP-28b | folge | P2 | 1,5–3 | 0,5–1 | WP-28, WP-47 | – | sonnet | IN_PROGRESS |
| WP-28c | folge | P2 | 3–5 | 0 | – | daten.mjs | opus | INTEGRATED |
| WP-07b | folge | P1 | 2–4 | 0,4–0,8 | WP-07, WP-16 | daten.mjs, stempelintegritaet.mjs | opus | REVIEW |
| WP-S1 | folge | P1 | 1–2 | 0 | WP-12 | – | sonnet | INTEGRATED |
| WP-19.0 | wp19 | P1 | 4–6 | 0 | WP-11, WP-22 | App.jsx, rechte.mjs, sicht.mjs | opus | INTEGRATED |
| WP-19.1 | wp19 | P1 | 4–6 | 2–3 | WP-19.0 | rechte.mjs, sicht.mjs | sonnet + opus-review | IN_PROGRESS |
| WP-19.2 | wp19 | P1 | 8–12 | 8–12 | WP-19.0, WP-19.1, WP-26 | rechte.mjs | opus | BLOCKED |
| WP-19.3 | wp19 | P1 | 5–8 | 5–8 | WP-19.1, WP-19.2, WP-16 | – | opus | BLOCKED |
| WP-19.4 | wp19 | P1 | 4–6 | 4–6 | WP-19.0 | – | sonnet + opus-review | BLOCKED |
| WP-19.5 | wp19 | P1 | 4–6 | 4–6 | WP-19.0, WP-19.4 | – | sonnet + opus-review | BLOCKED |
| WP-19.6 | wp19 | P1 | 8–12 | 8–12 | WP-19.0, WP-16, WP-19.7 | daten.mjs | opus | BLOCKED |
| WP-19.7 | wp19 | P1 | 7–11 | 7–11 | WP-16, WP-07 | daten.mjs, stempelintegritaet.mjs | opus | BLOCKED |
| WP-19.8 | wp19 | P1 | 4–6 | 4–6 | WP-19.4 | – | sonnet | BLOCKED |
| WP-19.9 | wp19 | P1 | 6–9 | 6–9 | WP-19.0, WP-19.4, WP-19.8, WP-43 | sicht.mjs, rechte.mjs | opus | BLOCKED |
| WP-19.10 | wp19 | P1 | 2–3 | 2–3 | WP-19.0 | – | sonnet | BLOCKED |
| WP-19.11 | wp19 | P1 | 2–4 | 2–4 | WP-19.10, WP-19.0 | – | sonnet | BLOCKED |
| WP-19.12 | wp19 | P1 | 2–4 | 2–4 | WP-19.0 | App.jsx | sonnet | BLOCKED |
| WP-19.13 | wp19 | P1 | 3–5 | 1,5–2,5 | WP-19.0, WP-19.1, WP-19.2, WP-19.3, WP-19.4, WP-19.5, WP-19.6, WP-19.7, WP-19.8, WP-19.9, WP-19.10, WP-19.11, WP-19.12 | – | opus (Rechte/Daten) / sonnet | IN_PROGRESS |
| WP-I1 | intelligence | P2 | 2–6 | 2–6 | E-21, WP-22, E-21i | – | sonnet + opus-review | BLOCKED |
| WP-I2 | intelligence | P2 | 3–6 | 0 | WP-11, E-21i | App.jsx | sonnet | INTEGRATED |
| WP-I3 | intelligence | P2 | 8–14 | 0 | WP-11, E-21i | – | sonnet | INTEGRATED |
| WP-I4 | intelligence | P2 | 8–14 | 4–7 | WP-I3, WP-22 | App.jsx, rechte.mjs | sonnet + opus-review | IN_PROGRESS |
| WP-I5 | intelligence | P2 | 4–8 | 0 | WP-I3, WP-I4 | App.jsx | sonnet | INTEGRATED |
| WP-I6 | intelligence | P2 | 3–5 | 0 | E-21i | App.jsx | sonnet | INTEGRATED |
| WP-I7 | intelligence | P2 | 14–26 | 7–13 | WP-I3, WP-I5, WP-I6 | – | sonnet | IN_PROGRESS |
| WP-I8 | intelligence | P2 | 8–14 | 8–14 | WP-I7 | App.jsx | sonnet | BLOCKED |
| WP-I9 | intelligence | P2 | 7–12 | 7–12 | WP-I7, WP-I8 | App.jsx | sonnet + opus-review | BLOCKED |
| WP-I10 | intelligence | P3 | 2–4 | 0 | E-21i | – | sonnet | INTEGRATED |
| WP-I11 | intelligence | P3 | 6–10 | 0 | WP-43, WP-I10 | – | opus | INTEGRATED |
| WP-I12 | intelligence | P3 | 14–24 | 0 | WP-11, WP-22, WP-I10 | App.jsx | sonnet | INTEGRATED |
| WP-I13 | intelligence | P3 | 14–24 | 0 | WP-I11, WP-I12 | – | sonnet + opus-review | INTEGRATED |
| WP-I14 | intelligence | P3 | 5–8 | 0 | WP-I13 | – | sonnet + opus-review | INTEGRATED |
| WP-I15 | intelligence | P3 | 8–14 | 0 | WP-I13, WP-05 | – | sonnet + opus-review | INTEGRATED |
| WP-I16 | intelligence | P3 | 8–14 | 4–7 | WP-I13, WP-I15 | App.jsx, rechte.mjs | opus | IN_PROGRESS |
| WP-I17 | intelligence | P3 | 6–10 | 0 | WP-I13 | App.jsx | sonnet | INTEGRATED |
| WP-I18 | intelligence | P3 | 2–4 | 2–4 | WP-I13, E-25 | – | sonnet | BLOCKED |
| WP-I19 | intelligence | P3 | 16–28 | 8–14 | WP-I13, WP-I17, WP-I12 | App.jsx | sonnet + opus-review | IN_PROGRESS |
| WP-I20 | intelligence | P3 | 16–28 | 8–14 | WP-I12, WP-I13, WP-I15, WP-I17 | App.jsx | sonnet + opus-review | IN_PROGRESS |
| WP-I21 | intelligence | P3 | 8–14 | 8–14 | WP-I19, WP-I20, E-24i | – | sonnet | BLOCKED |
| WP-I22 | intelligence | P3 | 8–14 | 8–14 | WP-I12, WP-I13, WP-I17 | App.jsx | sonnet | BLOCKED |
| WP-I23 | intelligence | P3 | 4–7 | 4–7 | WP-I13, WP-I17 | – | haiku + sonnet | BLOCKED |
| WP-I24 | intelligence | P3 | 5–9 | 2,5–4,5 | WP-I12, WP-I13, WP-I17 | App.jsx | sonnet | IN_PROGRESS |
| WP-I25 | intelligence | P3 | 7–12 | 7–12 | WP-I3, WP-I4, WP-I13 | – | sonnet | BLOCKED |
| WP-I26 | intelligence | P3 | 8–14 | 8–14 | WP-I3, WP-I8, WP-I13 | – | sonnet | BLOCKED |
| WP-I27 | intelligence | P3 | 20–34 | 20–34 | WP-I19, WP-I16, E-25, E-26 | – | opus | BLOCKED |
| WP-I28 | intelligence | P3 | 12–20 | 12–20 | WP-I12, WP-I13, WP-I19 | App.jsx | sonnet | BLOCKED |
| WP-I29 | intelligence | P3 | 18–30 | 9–15 | WP-I13, WP-I15, WP-I12 | App.jsx | sonnet | IN_PROGRESS |
| WP-I30 | intelligence | P3 | 4–8 | 2–4 | WP-I13, WP-I17 | App.jsx | sonnet | IN_PROGRESS |
| WP-I31 | intelligence | P3 | 9–15 | 4,5–7,5 | WP-I12, WP-I13 | – | sonnet + opus-review | IN_PROGRESS |
| WP-I32 | intelligence | P3 | 5–9 | 5–9 | WP-I28 | App.jsx | sonnet | BLOCKED |
| WP-I33 | intelligence | P3 | 8–14 | 8–14 | WP-I28 | App.jsx | sonnet | BLOCKED |
| WP-I34 | intelligence | P3 | 8–14 | 8–14 | WP-I8, WP-I9, WP-I13, E-27 | – | sonnet + opus-review | BLOCKED |
| WP-I35 | intelligence | P3 | 15–28 | 0 | WP-I15, E-21i | – | sonnet | BLOCKED |
| WP-I36 | intelligence | P3 | 5–9 | 5–9 | WP-I9, WP-I16 | App.jsx | sonnet | BLOCKED |
| WP-I37 | intelligence | P3 | 5–9 | 5–9 | WP-I1, WP-I2, WP-I3, WP-I4, WP-I5, WP-I6, WP-I7, WP-I8, WP-I9, WP-I10, WP-I11, WP-I12, WP-I13, WP-I14, WP-I15, WP-I16, WP-I17, WP-I18, WP-I19, WP-I20, WP-I21, WP-I22, WP-I23, WP-I24, WP-I25, WP-I26, WP-I27, WP-I28, WP-I29, WP-I30, WP-I31, WP-I32, WP-I33, WP-I34, WP-I36, E-28, E-24i | – | opus (Review) / sonnet | BLOCKED |
| E-1 | extern | P1 | 1–2 | 1–2 | WP-42a, WP-S1, E-16 | – | – | BLOCKED |
| E-2 | extern | P1 | 0,25–0,5 | 0,25–0,5 | E-1 | – | – | BLOCKED |
| E-3 | extern | P1 | 0,25–0,5 | 0,25–0,5 | E-1 | – | – | BLOCKED |
| E-4 | extern | P1 | 0,25–0,5 | 0,25–0,5 | E-1 | – | – | BLOCKED |
| E-5 | extern | P1 | 0,5 | 0,5 | E-1 | – | – | BLOCKED |
| E-6 | extern | P1 | 0,25–0,5 | 0,25–0,5 | E-1 | – | – | BLOCKED |
| E-7 | extern | P1 | 0,5–1 | 0,5–1 | WP-04 | – | – | READY |
| E-8 | extern | P1 | 0,25–0,5 | 0,25–0,5 | WP-05 | – | – | READY |
| E-9 | extern | P1 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-10 | extern | P1 | 0,25 | 0,25 | WP-32, WP-32d | – | – | READY |
| E-11 | extern | P1 | 0,25–0,5 | 0,25–0,5 | WP-31 | – | – | READY |
| E-12 | extern | P1 | 0,25–0,5 | 0,25–0,5 | WP-32 | – | – | READY |
| E-13 | extern | P1 | 0,25 | 0,25 | WP-03 | – | – | READY |
| E-14 | extern | P1 | 0,25–0,5 | 0,25–0,5 | E-13 | – | – | BLOCKED |
| E-15 | extern | P2 | 0,25–0,5 | 0,25–0,5 | – | – | – | READY |
| E-16 | extern | P2 | 0,1 | 0,1 | WP-27 | – | – | READY |
| E-17a | extern | P1 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-17 | extern | P1 | 3–8 | 3–8 | E-1, E-17a | – | – | BLOCKED |
| E-18 | extern | P1 | 0,5–1 | 0,5–1 | WP-36 | – | – | BLOCKED |
| E-19 | extern | P2 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-20 | extern | P2 | 0,25–0,5 | 0,25–0,5 | – | – | – | BLOCKED |
| E-21 | extern | P2 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-21i | extern | P2 | 0,5–1 | 0 | – | – | – | DONE |
| E-22 | extern | P2 | 1–3 | 1–3 | – | – | – | READY |
| E-23 | extern | P2 | 0,25–0,5 | 0,25–0,5 | WP-42 | – | – | BLOCKED |
| E-24 | extern | P2 | 1–3 | 1–3 | E-23, E-31 | – | – | BLOCKED |
| E-24i | extern | P2 | 2–5 | 2–5 | E-24, E-21i | – | – | BLOCKED |
| E-25 | extern | P2 | 1–3 | 1–3 | E-21i | – | – | BLOCKED |
| E-26 | extern | P2 | 1–2 | 1–2 | E-21i | – | – | BLOCKED |
| E-27 | extern | P2 | 0,5–1 | 0,5–1 | E-21i | – | – | BLOCKED |
| E-28 | extern | P2 | 0,5–1 | 0,5–1 | E-21i | – | – | BLOCKED |
| E-29 | extern | P0 | 1–2 | 1–2 | WP-16c | – | – | BLOCKED |
| E-30 | extern | P1 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-31 | extern | P1 | 0,5–1 | 0,5–1 | – | – | – | READY |
| E-32 | extern | P1 | 0,5–1,5 | 0,5–1,5 | – | – | – | READY |
| WP-19.R | wp19 | P1 | 7–11 | 7–11 | WP-19.0, WP-19.4 | – | sonnet + opus-review | BLOCKED |
| WP-PILOT | folge | P2 | 4–8 | 2–4 | WP-S1, WP-19.0, E-19 | – | sonnet | IN_PROGRESS |
| SI-P1 | acc45 | P1 | 1,5–3 | 0 | – | daten.mjs | opus | INTEGRATED |
| SI-P2 | acc45 | P1 | 1–2 | 0 | – | rechte.mjs | opus | INTEGRATED |
| SI-P3 | acc45 | P2 | 1–2 | 0 | – | – | opus | INTEGRATED |
| SI-P4 | acc45 | P1 | 3–5 | 0 | – | App.jsx, daten.mjs | opus | INTEGRATED |
| SI-P5 | acc45 | P3 | 1–2 | 0 | – | – | opus | INTEGRATED |
| SI-P6 | acc45 | P0 | 1,5–3 | 0 | – | daten.mjs | opus | INTEGRATED |
| SI-P7 | acc45 | P2 | 1,5–2,5 | 0 | – | daten.mjs | opus | INTEGRATED |
| SI-P8 | acc45 | P2 | 0,5–1 | 0 | – | – | opus | INTEGRATED |
| SI-P9 | acc45 | P2 | 0,5–1 | 0 | SI-P8 | – | opus | INTEGRATED |
| SI-P10 | acc45 | P2 | 0,5–1,5 | 0 | – | – | opus | INTEGRATED |
| SI-P11 | acc45 | P3 | 0,3–0,8 | 0 | SI-P10 | – | opus | INTEGRATED |
| SI-P6b | acc45 | P1 | 1,5–3 | 1,5–3 | SI-P6 | daten.mjs | opus | BLOCKED |
| WP-42R1 | acc45 | P1 | 0 | 0 | WP-16, WP-16c, WP-07b, WP-S1, WP-18, WP-33, WP-44, SI-P4 | – | opus | BLOCKED |
| WP-42R2 | acc45 | P1 | 0 | 0 | WP-42R1, WP-19.R, WP-21, WP-15, WP-30, SI-P6b, SI-P5, WP-32d, WP-40, WP-14c, WP-16b, WP-24b, WP-27c, WP-47b, ABN-S2-b | – | opus | BLOCKED |
| IMP-0 | acc45 | P1 | 0,5–1 | 0 | – | – | opus | INTEGRATED |
| IMP-1 | acc45 | P0 | 2–3,5 | 0 | IMP-0 | – | sonnet | INTEGRATED |
| IMP-2 | acc45 | P1 | 3–5 | 0 | IMP-0 | – | sonnet | INTEGRATED |
| IMP-3 | acc45 | P1 | 3–5 | 0 | IMP-0, IMP-2 | – | opus | INTEGRATED |
| IMP-4 | acc45 | P1 | 2,5–4 | 0 | IMP-1, IMP-3 | – | sonnet | INTEGRATED |
| IMP-5 | acc45 | P2 | 1,5–2,5 | 0 | IMP-3 | – | sonnet | INTEGRATED |
| IMP-6 | acc45 | P2 | 3–5 | 1,5–2,5 | IMP-3 | – | sonnet | IN_PROGRESS |
| IMP-7 | acc45 | P2 | 4–7 | 4–7 | IMP-6 | – | sonnet | BLOCKED |
| IMP-8 | acc45 | P2 | 2–3 | 1–1,5 | IMP-2 | – | haiku | IN_PROGRESS |
| IMP-9 | acc45 | P2 | 0,5–1 | 0 | IMP-0 | – | sonnet | INTEGRATED |
| IMP-10 | acc45 | P3 | 0,5–1 | 0 | IMP-4 | – | haiku | INTEGRATED |
| IMP-11 | acc45 | P2 | 0,5–1 | 0 | IMP-4 | – | sonnet | INTEGRATED |
| QS-1 | acc45 | P3 | 0,25–0,5 | 0 | – | – | haiku | INTEGRATED |
| QS-2 | acc45 | P3 | 0,5–1,5 | 0 | – | – | sonnet | INTEGRATED |
| QS-3 | acc45 | P3 | 0,5–1 | 0 | QS-2 | – | sonnet | INTEGRATED |
| OPT-1 | acc45 | P1 | 1–1,5 | 0 | SI-P4 | daten.mjs | opus | INTEGRATED |
| OPT-1-F | acc45 | P1 | 2–4 | 0 | OPT-1 | daten.mjs | opus | INTEGRATED |
| OPT-2 | acc45 | P1 | 0,5–1 | 0,5–1 | SI-P4, WR-3 | daten.mjs | opus | BLOCKED |
| OPT-4 | acc45 | P1 | 3–5 | 3–5 | SI-P4 | daten.mjs | opus | BLOCKED |
| WR-1 | acc45 | P1 | 1,5 | 0 | SI-P4 | daten.mjs | opus | INTEGRATED |
| WR-2 | acc45 | P1 | 1,5 | 0 | WR-1 | daten.mjs | opus | INTEGRATED |
| WR-3 | acc45 | P1 | 2,5 | 0 | WR-2 | daten.mjs | opus | INTEGRATED |
| WR-4 | acc45 | P1 | 1 | 1 | WR-3 | daten.mjs | opus | BLOCKED |
| WR-5 | acc45 | P1 | 2 | 2 | WR-1, WR-2, WR-3 | daten.mjs | sonnet | BLOCKED |
| WR-6 | acc45 | P2 | 1 | 0 | WR-3 | daten.mjs | sonnet | INTEGRATED |
| WR-7 | acc45 | P1 | 0,75 | 0,75 | WR-5 | daten.mjs | opus | BLOCKED |
| WR-8 | acc45 | P2 | 0,25 | 0,25 | WR-7 | daten.mjs | sonnet | BLOCKED |
| WR-9 | acc45 | P1 | 2–4 | 2–4 | OPT-4, WR-3 | daten.mjs | opus | BLOCKED |
| WR-BETREIBER | acc45 | P1 | 0 | 0 | WR-4 | daten.mjs | opus | BLOCKED |
| WP-I12a | intelligence | P3 | 4–8 | 0 | WP-I12 | App.jsx | sonnet | INTEGRATED |
| WP-I12b | intelligence | P3 | 1–2 | 0 | WP-I12 | App.jsx | sonnet | INTEGRATED |
| WP-I12c | intelligence | P3 | 0,5–1 | 0 | WP-I12 | App.jsx | sonnet | INTEGRATED |
| RB-1 | acc45 | P1 | 1–2 | 0 | – | App.jsx, daten.mjs | sonnet | INTEGRATED |
| RB-2 | acc45 | P1 | 3–5 | 0 | – | daten.mjs, App.jsx | sonnet | INTEGRATED |
| RB-3 | acc45 | P1 | 1–2 | 0 | RB-1, RB-2 | rechte.mjs | sonnet | INTEGRATED |
| RB-4 | acc45 | P1 | 2–3,5 | 0 | RB-2 | daten.mjs | sonnet | INTEGRATED |
| RB-5 | acc45 | P1 | 3–5 | 0 | RB-2 | App.jsx, daten.mjs | sonnet | INTEGRATED |
| WP-21-SV | acc45 | P2 | 1–2 | 0 | – | App.jsx | sonnet | INTEGRATED |
| WP-19-B4 | acc45 | P3 | 0,5–1 | 0 | – | – | sonnet | INTEGRATED |
| WP-19-B5 | acc45 | P3 | 0,3–0,8 | 0 | – | – | sonnet | INTEGRATED |
| WP-19-B6 | acc45 | P3 | 0,3–0,5 | 0,3–0,5 | – | – | sonnet | BLOCKED |
| WP-48-GB | acc45 | P2 | 1–3 | 0,5–1,5 | – | daten.mjs, App.jsx | opus | IN_PROGRESS |
| ABNAHME-V4 | acc45 | P1 | 3–6 | 0 | – | – | opus | INTEGRATED |
| WP-ST1 | acc45 | P1 | 2–5 | 2–5 | – | – | opus | BLOCKED |
| QS-4 | acc45 | P3 | 0,25–0,5 | 0 | – | – | sonnet | INTEGRATED |
| QS-5 | acc45 | P3 | 0,25–0,5 | 0 | – | – | sonnet | INTEGRATED |
| ABN-A2 | acc45 | P1 | 1–3 | 1–3 | – | – | opus | BLOCKED |
| ABN-A3 | acc45 | P2 | 1–3 | 1–3 | – | – | opus | BLOCKED |
| ABN-A4 | acc45 | P2 | 1–3 | 0 | – | – | opus | INTEGRATED |
| RB-P217 | folge | P1 | 1–2 | 1–2 | – | – | sonnet + opus | BLOCKED |
| ABN-S2 | acc45 | P1 | 1–3 | 1–3 | – | – | opus | BLOCKED |
| ABN-C1 | acc45 | P3 | 0,5–1 | 0,5–1 | – | – | opus | BLOCKED |
| ABN-B3 | acc45 | P3 | 0,25–0,5 | 0 | – | – | opus | INTEGRATED |
| QS-6 | acc45 | P3 | 0,25–0,5 | 0 | – | – | sonnet | INTEGRATED |
| QS-ZEIT | acc45 | P3 | 0,25–0,5 | 0 | – | – | sonnet | INTEGRATED |
| WP-ZEIT | acc45 | P2 | 9–15 | 4,5–7,5 | – | daten.mjs, rechte.mjs | opus | IN_PROGRESS |
| BE-1 | acc45 | P1 | 2–4 | 0 | – | – | opus | INTEGRATED |
| BE-2 | acc45 | P1 | 2–4 | 0 | – | – | opus | INTEGRATED |
| BE-3 | acc45 | P2 | 2–4 | 2–4 | – | – | sonnet | BLOCKED |
| V4-0 | folge | P2 | 0,5–1 | 0 | – | – | opus | INTEGRATED |
| V4-1 | folge | P2 | 2–3 | 1–1,5 | V4-0 | package.json | opus | IN_PROGRESS |
| V4-2 | folge | P2 | 1–2 | 0 | V4-1, WP-40 | App.jsx | opus | INTEGRATED |
| V4-2b | folge | P1 | 0,5–1 | 0 | V4-2 | App.jsx | opus | INTEGRATED |
| V4-2c | folge | P2 | 0,25–0,5 | 0 | V4-2 | – | opus | INTEGRATED |
| V4-2d | folge | P2 | 0,25–0,5 | 0 | V4-2c | – | opus | INTEGRATED |
| V4-3 | folge | P2 | 1–2 | 1–2 | V4-1, WP-40, WP-48-GB | App.jsx | opus | BLOCKED |
| V4-3a | folge | P2 | 1–1,5 | 0,2–0,3 | V4-2 | App.jsx | opus | REVIEW |
| V4-3b | folge | P2 | 4–7 | 2–3,5 | V4-3a | src/ansichten | sonnet | IN_PROGRESS |
| V4-3c | folge | P2 | 2–3 | 2–3 | V4-3a, WP-40 | – | sonnet | BLOCKED |
| V4-3d | folge | P3 | 2–5 | 2–5 | V4-3b | src/ansichten | sonnet | BLOCKED |
| A11Y-1 | folge | P2 | 0,25–0,5 | 0 | – | src/ansichten | sonnet | INTEGRATED |
| A11Y-2 | folge | P2 | 0,25–0,5 | 0 | A11Y-1 | src/ansichten | sonnet | INTEGRATED |
| V4-4 | folge | P2 | 2–3 | 1–1,5 | V4-1, WP-33 | – | opus | IN_PROGRESS |
| V4-5 | folge | P2 | 3–5 | 3–5 | V4-2 | – | opus | BLOCKED |
| V4-6 | folge | P2 | 2–4 | 2–4 | V4-3, V4-4, V4-3a, V4-3b, V4-3c | – | opus | BLOCKED |
| DEP-1 | folge | P2 | 0,5–1 | 0,1–0,2 | – | – | opus | REVIEW |
| DEP-2 | folge | P3 | 0,5–1 | 0,1–0,2 | – | – | opus | REVIEW |
| DEP-3 | folge | P3 | 3–5 | 3–5 | – | – | opus | BLOCKED |
| DEP-4 | folge | P3 | 0,5–1 | 0,5–1 | – | – | opus | BLOCKED |
| REL-0 | acc45 | P1 | 0,5–1 | 0 | – | package.json | opus | INTEGRATED |
| REL-0c | acc45 | P2 | 0,5–1 | 0,5–1 | REL-0 | – | opus | BLOCKED |
| REL-1 | folge | P1 | 1–1,5 | 0 | – | – | opus | INTEGRATED |
| REL-2 | folge | P1 | 1–2 | 1–2 | REL-1 | – | opus | BLOCKED |
| REL-3 | folge | P1 | 1–2 | 1–2 | REL-1, WP-09 | – | opus | BLOCKED |
| REL-4 | folge | P1 | 1–1,5 | 1–1,5 | REL-3, E-7, E-8 | – | sonnet | BLOCKED |
| DRIFT-D1-D3 | acc45 | P3 | 0,5–1 | 0 | – | – | sonnet | INTEGRATED |
| RST-1 | folge | P2 | 0,5–1 | 0,1–0,2 | – | – | sonnet (Text) + opus (Gegenlesen) | REVIEW |
| RST-2 | folge | P2 | 2–3 | 0,4–0,6 | – | – | opus | REVIEW |
| RST-3 | folge | P1 | 1–2 | 1–2 | – | – | sonnet | READY |
| RST-4 | folge | P3 | 1 | 1 | RST-2 | – | sonnet | BLOCKED |
| RST-5 | folge | P1 | 2,5–4 | 0,5–0,8 | – | – | opus | REVIEW |
| RST-6 | folge | P2 | 2 | 2 | RST-5, REL-2 | – | opus | BLOCKED |
| RST-7 | folge | P1 | 2–3 | 0 | – | – | sonnet + opus | INTEGRATED |
| RST-8 | folge | P3 | 1,5 | 1,5 | – | – | opus | BLOCKED |
| RST-9 | folge | P3 | 1–1,5 | 1–1,5 | – | – | sonnet | READY |
| FREIGABE-S2 | folge | P2 | 0,5–1 | 0,5–1 | – | – | sonnet | READY |
| WEBSITE-W4 | acc45 | P1 | 0,5–1 | 0,5–1 | WEBSITE-W3b | – | sonnet | BLOCKED |
| WEBSITE-W3b | acc45 | P1 | 0,5 | 0,5 | – | – | sonnet | READY |
| WEBSITE-W5 | acc45 | P2 | 3–5 | 3–5 | – | – | sonnet | BLOCKED |
| WEBSITE-W6 | acc45 | P2 | 0,5–1 | 0,5–1 | – | – | opus | BLOCKED |
| V4-4b | folge | P2 | 0,5–1 | 0 | V4-4 | – | sonnet | INTEGRATED |
| GATE-EW1 | folge | P1 | 1,5–3 | 0 | – | – | opus | INTEGRATED |
| GATE-EW2 | folge | P1 | 0,5–1 | 0 | GATE-EW1 | – | opus | INTEGRATED |
| GATE-EW3 | folge | P1 | 0,5–1 | 0,5–1 | – | – | sonnet | BLOCKED |
| GATE-EW4 | folge | P1 | 0,5–1 | 0 | GATE-EW1 | – | opus | INTEGRATED |
| GATE-EW5 | folge | P1 | 0,5–1 | 0 | GATE-EW1, GATE-EW2, GATE-EW4 | – | sonnet | INTEGRATED |
| GATE-EW6 | folge | P2 | 0,25–0,5 | 0,25–0,5 | GATE-EW3 | – | sonnet | BLOCKED |
| ABN-A2-Folge | acc45 | P2 | 2–4 | 2–4 | ABN-A2 | – | opus | BLOCKED |
| ABN-S2-b | acc45 | P1 | 1–2 | 1–2 | ABN-S2 | – | opus | BLOCKED |
| ABN-S2-de | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | – | – | haiku | READY |
| ABN-S2-H | acc45 | P2 | 0,25–0,5 | 0,25–0,5 | – | – | haiku | READY |
| MODINERT-L4 | acc45 | P2 | 0,5–1 | 0 | – | – | opus | INTEGRATED |
| MODINERT-L3 | acc45 | P2 | 0,25–0,5 | 0,25–0,5 | – | – | sonnet | READY |
| GATE-DEPLOY-DIGEST | folge | P2 | 0,5–1 | 0,5–1 | GATE-EW1 | – | opus | BLOCKED |
| GATE-RUECKHALT-AU6 | folge | P2 | 0,25–0,5 | 0,25–0,5 | GATE-EW2 | – | opus | BLOCKED |
| GATE-VPS-SIGNATUR | folge | P2 | 1–2 | 1–2 | GATE-EW1 | – | opus | BLOCKED |
| SSOT-UK1 | acc45 | P2 | 0,5–1 | 0,5–1 | – | – | sonnet | BLOCKED |
| SSOT-UK2 | acc45 | P2 | 0,25–0,5 | 0,25–0,5 | SSOT-UK1 | – | sonnet | BLOCKED |
| RC-WECHSEL | acc45 | P1 | 0,5–1 | 0,5–1 | GATE-EW1, GATE-EW2, GATE-EW3, GATE-EW4, GATE-EW5, RST-5, RST-7 | – | opus | BLOCKED |
| K4-P1 | folge | P1 | 0,5–1 | 0,5–1 | – | – | sonnet | BLOCKED |
| K4-P2 | acc45 | P2 | 0,5 | 0,1 | – | – | sonnet | REVIEW |
| K4-P3 | folge | P1 | 1–1,5 | 0 | – | – | sonnet | INTEGRATED |
| K4-P4 | folge | P1 | 1,5–2 | 0 | K4-P3 | – | opus | INTEGRATED |
| K4-P5 | acc45 | P2 | 1 | 1 | K4-P1 | – | sonnet | BLOCKED |
| K4-P6 | acc45 | P2 | 0,25 | 0,25 | K4-P1 | – | haiku | BLOCKED |
| K4-P7 | folge | P1 | 0,25 | 0 | – | – | haiku | INTEGRATED |
| K4-P8 | acc45 | P2 | 0,25 | 0,25 | – | – | opus | BLOCKED |
| WEBSITE-W7 | acc45 | P2 | 0,5–1 | 0,5–1 | WEBSITE-W4 | – | sonnet | BLOCKED |
| WEBSITE-W8 | acc45 | P2 | 0,25–0,5 | 0,25–0,5 | – | – | sonnet | BLOCKED |
| V4-4c | folge | P2 | 1–2 | 1–2 | V4-4 | – | sonnet | BLOCKED |
| V4-4e | folge | P2 | 0,5–1 | 0 | – | – | sonnet | INTEGRATED |
| V4-4d | folge | P2 | 0,5–1 | 0,5–1 | V4-4b, V4-4e | – | sonnet | BLOCKED |
| WEBSITE-W8-1 | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | – | – | sonnet | BLOCKED |
| W225 | acc45 | P0 | 0,5–1 | 0,25–0,5 | – | daten.mjs, rechte.mjs, package.json | opus | IN_PROGRESS |
| W225-LIEFERUNG | acc45 | P0 | 0,25–0,5 | 0,25–0,5 | W225 | – | sonnet | BLOCKED |
| W227 | acc45 | P1 | 0,5–1 | 0,1–0,2 | W233 | – | sonnet | REVIEW |
| W227-BETRIEB | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | W227, W233 | – | sonnet | BLOCKED |
| W226 | acc45 | P1 | 0,5–1 | 0,1–0,2 | – | – | sonnet | REVIEW |
| E-DEPLOY-1 | acc45 | P1 | 1–2 | 0,5–1 | – | – | opus | IN_PROGRESS |
| E-DEPLOY-3 | acc45 | P1 | 1–3 | 1–3 | E-DEPLOY-1 | – | sonnet | BLOCKED |
| MODULPRUEFUNG-AUTO | acc45 | P1 | 0,5–1,5 | 0,5–1,5 | – | – | sonnet | READY |
| BETREIBERSITZUNG | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | E-DEPLOY-1, MODULPRUEFUNG-AUTO | – | sonnet | BLOCKED |
| E8-ABNAHME | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | – | – | sonnet | BLOCKED |
| W204-LIEFERUNG | acc45 | P1 | 0,25–0,5 | 0,25–0,5 | E8-ABNAHME | – | sonnet | BLOCKED |
| VARIANTE-C | acc45 | P2 | 3–6 | 3–6 | W204-LIEFERUNG, W228, WP48-9-MATRIX | – | sonnet | BLOCKED |
| W218 | acc45 | P2 | 0,5–1 | 0,1–0,2 | – | – | sonnet | REVIEW |
| W219 | acc45 | P2 | 0,5–1 | 0,1–0,2 | – | package.json | sonnet | REVIEW |
| W228 | acc45 | P2 | 0,5–2 | 0,1–0,4 | W218, W219 | – | sonnet | REVIEW |
| W223 | acc45 | P2 | 0,25–1 | 0,05–0,2 | – | – | sonnet | REVIEW |
| W220 | acc45 | P3 | 0,25–0,5 | 0,05–0,1 | – | – | sonnet | REVIEW |
| W221 | acc45 | P3 | 0,25–0,5 | 0,05–0,1 | – | – | sonnet | REVIEW |
| WP48-9-MATRIX | acc45 | P2 | 0,25–0,5 | 0,25–0,5 | W218, W219 | – | sonnet | BLOCKED |
| N04-UI | acc45 | P2 | 0,5–2 | 0,5–2 | – | – | sonnet | READY |
| E7W-LISTE | acc45 | P2 | 0,25–1 | 0,25–1 | – | – | sonnet | READY |
| N14-REST | acc45 | P3 | 0,5–2 | 0,5–2 | W228 | – | sonnet | BLOCKED |
| WP40-TEXTABSTAND | acc45 | P3 | 0,25–0,5 | 0,25–0,5 | – | – | sonnet | READY |
| DOKU-NACHZUG | acc45 | P3 | 0,1–0,25 | 0,1–0,25 | – | – | sonnet | READY |
| N13-ENTLASTUNG | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| AKTIVIERUNGEN | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| EXTERNE-PRUEFUNG | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| N08C-EINSAETZE | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| A-AUSLEGUNG | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| MEHRSCHICHTIG-BETREIBER | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| P2-38 | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| BETREIBER-NACHWEISE | acc45 | P3 | 0,25–1 | 0,25–1 | – | – | sonnet | BLOCKED |
| W233 | acc45 | P1 | 0,25–1 | 0,05–0,2 | – | – | sonnet | REVIEW |
| W234 | acc45 | P1 | 0,25–1 | 0,13–0,5 | – | – | sonnet | IN_PROGRESS |
| W230 | acc45 | P3 | 0,25–1 | 0,05–0,2 | – | – | sonnet | REVIEW |
| W231 | acc45 | P2 | 0,25–1 | 0,05–0,2 | – | – | sonnet | REVIEW |
| W232 | acc45 | P3 | 0,25–1 | 0,05–0,2 | – | – | sonnet | REVIEW |
