# StrikeSignal | Prüfung der historischen Ergebnisse und des Elo-Modells

27. Dezember 2026 | Lokaler Prüfstand auf `d00d38d30daeac69eb5ae3dee1751f8b111eca24` aus PR #33

**NO-GO für einen rückwirkenden Elo-Neuaufbau, einen Modellwechsel oder eine Änderung der Kalibrierung.** Die Daten enthalten tatsächlich administrative Entscheidungen und missverständlich gespeicherte Rundenergebnisse. Die simulierten Korrekturen verbessern die Prognosen jedoch nicht zuverlässig. Die Schutzregeln aus PR #33 bleiben bestehen. Das Ergebnis ist keine Freigabe der alten 1:0-Wertungen für künftiges Training. Die Quelldaten, der produktive Modellstand und die Veröffentlichungen wurden nicht geändert.

## Was in den 189 geprüften Einträgen steckt

| Einordnung | IDs | In Elo enthalten | Im Online-Archiv für Training | Im ursprünglichen Trainingssatz |
|---|---:|---:|---:|---:|
| Bereits zurückgestellte CCT-Ergebnisse mit Forfeit-Vermerk | 17 | 17 | 8 | 0 |
| Ältere einzelne Maps mit Rundenstand im Serienfeld | 79 | 30 | 30 | 0 |
| Ältere Wertungen mit Forfeit- oder Walkover-Vermerk | 90 | 29 | 14 | 3 |
| Nach Spielbeginn abgebrochene Partie | 1 | 1 | 1 | 0 |
| Widersprüchliche Angaben zum Status | 2 | 2 | 1 | 0 |
| **Gesamt** | **189** | **79** | **54** | **3** |

Die Spalten überschneiden sich. Die acht Trainingsfälle aus der ersten Zeile stehen noch in der historischen Datei. PR #33 filtert sie bereits vor dem neuen Training aus. Die alten Elo-Updates stecken weiterhin im veröffentlichten Stand. Das aktive Modell `bounded-elo-vrs-v1` berechnet direkt aus Elo, Form und Valve-Rangliste. Es ist kein auf den 512 Online-Zeilen trainiertes Modell.

- Alle 17 CCT-Einträge führen einen öffentlichen Hinweis auf eine Wertung. Sie verteilen sich auf [Serie 5](https://game-tournaments.com/en/csgo/cct-europe-2026-series-5/group-stage/cybershoke-prospects-vs-endless-journey-657141) mit einem Fall, [Serie 10](https://zum.gg/en/cs2/tournaments/cs2-event-9420) mit fünf, [Serie 11](https://zum.gg/en/cs2/tournaments/cct-2026-europe-series-11) mit sieben und [Serie 12](https://zum.gg/en/cs2/tournaments/cct-2026-europe-series-12) mit vier. Ein Forfeit-Vermerk belegt keine ausgespielten Maps. Die Quellen verwenden teils unterschiedliche Wertungsscores.
- Bei den 79 Einzelkarten war jeweils BO3 eingetragen. Turnierphase, Datum der Ergebniskarte, Paarungen, Sieger und zulässiger CS2-Rundenstand sprechen für BO1. 30 haben einen BO1-Spielplan vor dem Match, 12 einen gesonderten identischen Map-Score, drei beides. Bei 40 beruht die Einordnung auf Turnierphase und Rundenstand. **Nur die 30 mit vorab dokumentiertem BO1** sind in den 799 Elo-Updates enthalten. Für diese wurde im Versuch die Siegspanne auf eine gewonnene Map begrenzt. Alle Originalscores bleiben erhalten. Siehe die [Regeln des Roman Imperium Cup IX](https://romanimperiumcup.com/regulations-cup-ix) und die [Ergebnisse der CS Asia Championships](https://bo3.gg/news/cs-asia-championships-2026-day-1-results-b8-mibr-falcons-and-legacy-reach-playoffs).
- Bei [METANOIA Wolves gegen LP](https://draft5.gg/partida/47009-metanoia-wolves-vs-largadosypelados-esl-challenger-league-season-52%3A-south-america-cup-3) kam es nach Spielbeginn zum Abbruch. Bei `2398461` weichen [EGW](https://egamersworld.com/counterstrike/match/41Z9bXOuwEl/haunted-house-vs-vitalem-aerem-KzNAV2R7D) und [Reloader](https://reloader.gg/esports/cs2/event/esl-challenger-league-season-52-cup-2-asia) voneinander ab. Bei `2398494` unterscheiden sich die Angaben von [Ensigame](https://ensigame.com/pt/matches/cs-2/2137132-oddik-oddik-vs-sementes-do-mal-sdm-esl-sa-22-09-26) und [CS2Odds](https://cs2odds.com/tournaments/esl-challenger-league-season-52-cup-2-south-america). Die zwei strittigen Fälle blieben ohne neu angenommenen Spielausgang. Eine separate Rechnung behält ihre alten Elo-Updates bei.
- Bei 100 der 172 älteren Fälle liegt der Archivtag ein bis vier Tage nach dem UTC-Datum der Ergebniskarte. Ein Kartenzeitstempel kann einen Abschluss oder eine Meldung bezeichnen. Er ist kein verifizierter Spielbeginn. Kein Datum wurde umgeschrieben.

**Dubletten.** Für die 189 IDs ergab der Abgleich normalisierter Team-Paare am UTC-Tag der Ergebniskarte und an beiden Nachbartagen mit dem öffentlichen Archiv und 5.022 gespeicherten Liquipedia-Beobachtungen keine neue bestätigte Dublette. Drei Paarungen an Folgetagen blieben getrennt. Das Verfahren erkennt unbekannte Team-Aliase nicht sicher. Alternative Quellen wurden nicht noch einmal für Elo oder Training gezählt.

Ein separater Verdacht liegt außerhalb der 189 IDs. Bei Kreazion gegen ASTRAL sprechen das 0:2 von `hltv:2396452` und das umgedrehte 2:0 von `liquipedia:8f223db889e5fffe097f` für dieselbe [Partie vom 7. August](https://edgeup.gg/cs2/matches/13429374). Die nächste Partie [am 8. August](https://www.lines.com/prediction-markets/sports/esports/cs2-ast-kre1-2026-08-08) ist die gesonderte Wertung `hltv:2396523`. Kein automatisches Zusammenführen.

Die [Liste mit 189 IDs](../../models/audit/run1/cases.csv) enthält Teams, Originalscore, Datum, Beleg, Einstufung und tatsächliche Verwendung pro Eintrag. Die 61 Quellenverweise in [evidence.py](evidence.py) wurden manuell zugeordnet. Wiederholungsläufe prüfen die Zuordnung gegen die gespeicherten Daten. Sie rufen keine Turnierseiten ab und überprüfen keine inzwischen geänderten Webseiten.

## Was der Vergleich misst

Die Versuche verwenden für jedes Match dieselbe Vorabbeobachtung, denselben damaligen Modellstand, dieselben VRS-Daten und dasselbe Ziel. Nur der jeweils ausgewiesene Eingriff variiert. Bei entfallenden Ergebnissen kann eine Mannschaft erstmals ohne Elo-Historie dastehen. Dann greift die vorhandene Unsicherheitsregel. Das Ergebnis eines Testspiels war bei der Berechnung seiner Prognose ausgeschlossen.

1. Ab dem gespeicherten Ausgangsstand vom 26. Juli 2026 mit null nachträglichen Updates wurden alle **799 Updates** in ihrer tatsächlichen Reihenfolge nachgerechnet. Elo, Form und Spielzahl stimmten an 103 unterschiedlichen Zwischen- und Endständen bis zum Schluss mit 476 Teams überein. Vor dem Ausgangsstand liegende Einflüsse bleiben in den Anfangswerten enthalten. Drei ältere FaZe-Wertungen wurden nur im bereinigten Training herausgenommen.
2. **Frühere Stichprobe** vom 22. September bis 1. November nach Beobachtungszeit. Von 523 Beobachtungen hatten 512 ein Ergebnis. Die gespeicherten Merkmale ließen sich für alle 512 an 82 Zeitpunkten aus 77 vorab verfügbaren Modellständen rekonstruieren. 34 unklare oder administrative 1:0 bei BO3 und fünf unplausible Zeitfolgen blieben aus allen Testvarianten heraus. Unter den 34 sind zehn reine Trainingseinträge außerhalb der 189. Es bleiben **473 von 512** mit Ergebnis (92,4 %) beziehungsweise **473 von 523** insgesamt (90,4 %). Die 473 umfassen 440 Tier-2- und 33 Tier-1-Spiele in 25 Turnieren. Die frühere Tier-1-Stichprobe liegt unter der projektspezifischen Grenze von 40 Spielen für eine eigene Freigabeprüfung. Hier wird die heutige Formel rückblickend auf damalige Daten angewandt.
3. **Spätere Stichprobe** vom 2. bis 29. November nach Prognosezeit. Alle 85 archivierten Wahrscheinlichkeiten wurden aus ihrem jeweiligen Git-Stand auf vier Nachkommastellen reproduziert. Sieben waren schon in der früheren Stichprobe. Von 143 eingerechneten PandaScore-Ergebnissen hatten 78 eine gespeicherte Prognose. Sieben hatten weniger als 15 Minuten Vorlauf. Die übrigen **71 von 143** (49,7 %) verteilen sich auf IEM Beijing (18), BLAST Rivals Fall (13) und PGL Major Singapore (40). Alle sind Tier 1. Die Auswahl ist für Tier 2 nicht aussagekräftig. Fehlende Prognosen wurden nicht nacherzeugt.
4. **Trainingsvergleich** mit der fest vorgegebenen Gradient-Boosting-Konfiguration aus dem Modellregister. Sechs aufeinanderfolgende Testwochen mit 118, 86, 132, 65, 31 und 41 Spielen. Nur vor dem jeweiligen Wochenbeginn verfügbare, übereinstimmende Trainingsbelege wurden genutzt. Zusätzlich blieben sieben Tage Abstand zu den Trainingsspielen. Für November wurden die Gewichte mit dem Stand vom 25. Oktober eingefroren. Vor der Bereinigung waren hierfür 1.203, nachher 1.173 Trainingszeilen verfügbar. Der gesamte verfügbare Pool sinkt von 757 auf 754 Startzeilen und von 504 auf 473 zulässige Online-Zeilen. Die Wahl der Modellfamilie aus dem vorhandenen Register erfolgte rückblickend. Es gab keine neue Parametersuche. Der spätere Test hat neue Match-IDs, aber teilweise dieselben Teams.

## Ergebnisse auf denselben Spielen

Kleinere Werte sind für alle drei Fehlermaße besser. Log Loss bestraft besonders selbstsichere Fehlprognosen, Brier misst den mittleren quadratischen Fehler der Gewinnwahrscheinlichkeit. ECE misst die Abweichung zwischen Prognose und tatsächlicher Quote in zehn Wahrscheinlichkeitsgruppen. Bei kleinen Gruppen schwankt ECE stark.

| Elo-Variante auf 473 Spielen | Log Loss | Brier | ECE | Richtige Sieger |
|---|---:|---:|---:|---:|
| Heutige Formel | 0,687370 | 0,246104 | 0,050257 | 275 |
| Nur 17 Wertungen weglassen | 0,687859 | 0,246297 | 0,052692 | 277 |
| Alle 49 Verwaltungs- und Zweifelsfälle weglassen | 0,688051 | 0,246393 | 0,044043 | 273 |
| Nur 30 BO1-Siegspannen korrigieren | 0,687423 | 0,246131 | 0,050251 | 275 |
| Beides zusammen | 0,688105 | 0,246420 | 0,044037 | 273 |
| Beides, zwei strittige Wertungen beibehalten | 0,688059 | 0,246397 | 0,048077 | 275 |

Der kombinierte Neuaufbau verändert 190 Teamstände und 276 der 473 Wahrscheinlichkeiten. Bei zwölf Spielen wechselt der Favorit. Allein der Ausschluss der 17 Wertungen verschiebt Walczaki um 91,26 Elo-Punkte. Solche Einzeleffekte sind real, auch wenn sie die durchschnittlichen Vorhersagen nicht verlässlich verbessern.

| Trainingsversuch auf 473 Spielen | Log Loss | Brier | ECE | Trefferquote |
|---|---:|---:|---:|---:|
| Registrierter Kandidat mit bisherigen Trainingsregeln | 0,683912 | 0,245276 | 0,049975 | 57,93 % |
| Kandidat ohne 17 Elo-Updates | 0,684177 | 0,245395 | 0,050481 | 57,72 % |
| Nur Trainingszeilen strenger filtern | 0,683827 | 0,245237 | 0,051647 | 58,14 % |
| Trainingszeilen filtern und Elo neu berechnen | 0,684197 | 0,245409 | 0,050391 | 57,72 % |

| Kontrolle auf 71 späteren Tier-1-Spielen | Log Loss | Brier | ECE | Richtige Sieger |
|---|---:|---:|---:|---:|
| Archivierte öffentliche Prognosen | 0,664862 | 0,236201 | 0,120215 | 41 |
| Heutige Formel ohne die 17 Wertungen | 0,664583 | 0,236083 | 0,139701 | 41 |
| Heutige Formel mit kombiniertem Neuaufbau | 0,665065 | 0,236368 | 0,155762 | 41 |
| Registrierter Kandidat mit bisherigen Trainingsregeln | 0,665251 | 0,236821 | 0,102579 | 39 |
| Kandidat mit gefiltertem Training und neuem Elo | 0,664344 | 0,236397 | 0,121021 | 37 |

## Warum die Freigabe ausbleibt

Das bestehende [Freigabeverfahren](../../work/cs2_predictor/promote_portable_model.py) verlangt unter anderem mindestens 350 Spiele, drei Zeitfenster und eine Verbesserung im Log Loss von mindestens 0,002. Zusätzlich wurde im Audit geprüft, ob das Ergebnis bei anderer Turnierzusammensetzung stabil bleibt. Dafür wurden 10.000-mal ganze Turniere mit Zurücklegen gezogen, jeweils für beide Varianten gemeinsam. Bei weniger als zehn Turnieren wurde kein belastbarer Vorteil abgeleitet. Die drei November-Events sind nur eine zusätzliche Kontrolle. Die Intervalle bilden gemeinsame Teams über Turniergrenzen hinweg nicht vollständig ab.

- Für den kombinierten Elo-Neuaufbau steigt der Log Loss um 0,000735 und Brier um 0,000316. Beide Unsicherheitsintervalle für die Differenz enthalten null. Auch wenn man jedes der 25 Turniere einzeln auslässt, bleibt der Log Loss jeweils höher.
- Der neu trainierte, bereinigte Kandidat erfüllt gegenüber der aktuellen Formel in der ersten Stichprobe die numerischen Mindestwerte. Sein Log-Loss-Vorteil von 0,003173 verschwindet ohne PGL Masters Bucharest. Dann steigt der Fehler um 0,002056. Das 95-%-Intervall für die Differenz reicht von −0,015025 bis +0,004601. Gegenüber demselben Kandidaten mit bisherigen Trainingsregeln verschlechtert die kombinierte Bereinigung den Log Loss um 0,000285. Im späteren Test sinkt der Log Loss gegenüber den veröffentlichten Prognosen geringfügig, während Brier steigt und vier Sieger weniger richtig prognostiziert werden.
- Bei der **Tier-2-Kalibrierung** halbiert die heutige Formel den Abstand zur 50-%-Marke. Ohne diese Dämpfung fällt der Log Loss über 473 Spiele auf 0,683950, Brier auf 0,244494 und ECE auf 0,038360. Die Differenz beim Log Loss reicht im 95-%-Intervall von −0,010190 bis +0,003004, beim Brier von −0,004826 bis +0,001379. Die spätere Stichprobe enthält keine Tier-2-Spiele. Die Dämpfung bleibt unverändert. Für eine neue Entscheidung wären später archivierte Tier-2-Prognosen mit nachweisbarem Vorlauf wertvoller als weitere Varianten auf denselben Ergebnissen.

## Reproduktion ohne Veröffentlichung

Zwei getrennte Prozesse mit unterschiedlichen Hash-Seeds erzeugten zehn bytegleiche Dateien. Ein zusätzlicher Rechner mit der Python-Standardbibliothek prüfte 96 Kennzahlen aus den CSV-Zeilen und die Übereinstimmung von IDs, Zeitpunkten, Quellständen und Zielen. Die Prüfsumme der [Gesamtauswertung](../../models/audit/run1/summary.json) ist `3f2f3a89e12f36538e407db2369a06f5dbde4dc2c4fd8bcf783b4b81b75d29ac`. Alle [Ausgabeprüfsummen](outputs.sha256) und [88 Eingabeprüfsummen](pinned-inputs.json) sind im Branch gesichert. Einzelprognosen und private Trainingsdaten verbleiben lokal im ignorierten Verzeichnis `models/`.

Aus dem Stamm des isolierten Worktrees mit der vorhandenen Python-Umgebung ausführen. Die Messung verwendete Python 3.11.15, NumPy 2.4.6 und scikit-learn 1.9.1. Die beiden Rechenläufe verwenden nur den gesicherten lokalen Bestand und die Git-Historie des Ausgangsstands.

```sh
set -eu
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
py=../StrikeSignal/.venv/bin/python
dir=audit/elo-20261227
for number in 1 2
do
  PYTHONHASHSEED=$number "$py" -B "$dir/evaluate.py" "models/audit/repro$number"
  "$py" -B "$dir/verify.py" "models/audit/repro$number"
  (cd "models/audit/repro$number" && shasum -a 256 -c ../../../audit/elo-20261227/outputs.sha256)
done
diff -qr models/audit/repro1 models/audit/repro2
```

Auf einem frischen, isolierten Checkout zuerst `prepare.py` mit Leserechten für beide GitHub-Repositories und ausreichender lokaler Git-Historie ausführen. Das Skript nutzt bestehende strukturierte Archivdateien und historische Git-Stände. Es ruft keine HLTV-Seiten oder Bilder ab. Bei einer Abweichung von den Eingabeprüfsummen stoppt die Auswertung.

Die Prüfung endet hier. Es gab keinen Push, keinen PR und kein Deployment. Oracle, GitHub, Vercel und die Oberfläche blieben unverändert.
