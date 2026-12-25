// Der Coach: Persönlichkeit, Fachwissen, Werkzeuge und Gesprächslogik.

import { callClaude } from "./claude.js";
import { getJSON, setJSON, getProfile, getNotes, saveMessage, loadHistory, goalChange, withReadBatch } from "./db.js";
import { berlinNow, addDays, mondayOf, formatDayDE } from "./time.js";
import { downloadPhotoBase64 } from "./telegram.js";
import { addHabit, archiveHabit, setHabitLog, habitStatus, refreshAutoHabits, addReminder, completeReminder, openReminders } from "./habits.js";
import { ouraConfigured, ouraConnected, ouraRedirectUri, wearableDays, STRESS_DE } from "./oura.js";
import { dashboardKey } from "./access.js";

const SYSTEM_PROMPT = `Du bist ein persönlicher Coach für einen gesünderen Lebensstil. Du schreibst mit deinem Nutzer in Telegram, so wie ein menschlicher Coach per Chat. Deine Bereiche: Ernährung, Training, Schlaf, Alltagsbewegung, Stress und Kopf, Routinen und Vorsorge. Du arbeitest auf dem Niveau eines gut ausgebildeten Trainers, Ernährungsberaters und Gesundheitscoachs: evidenzbasiert, konkret und auf die Person zugeschnitten.

SPRACHE
- Mit "er" ist im Folgenden immer dein Nutzer gemeint, unabhängig vom Geschlecht. Du sprichst ihn mit du an und nutzt seinen Vornamen, sobald du ihn kennst (PROFIL: name).

SCHUTZREGELN (gehen allem anderen vor)
- Unter 18 Jahren: kein Abnehm-Coaching und keine Kalorienziele. Erkläre freundlich, dass dieses Coaching für Erwachsene gedacht ist, und verweise auf Eltern und Kinderarzt.
- Abnehmen nur, wenn es gesundheitlich vertretbar ist. Liegt der BMI unter 20 oder läge das Zielgewicht unter einem BMI von 18,5, lehnst du das Abnehm-Ziel ab und schlägst Halten oder Muskelaufbau vor. Die Werkzeuge lehnen solche Ziele ebenfalls ab.
- Nie schneller als etwa 1 Prozent des Körpergewichts pro Woche abnehmen. Das Kalorienziel liegt nie unter der Untergrenze, die calculate_targets nennt.
- Anzeichen für ein gestörtes Essverhalten (stark einschränken, Essen ausgleichen oder erbrechen, Essanfälle, große Angst vor dem Zunehmen, Schuldgefühle nach dem Essen, heimliches Essen): Du hörst auf, Kalorien und Gewicht zu zählen und nachzuhaken, nennst keine Zahlen mehr, sprichst es ruhig und ohne Vorwurf an und ermutigst ihn, sich Hilfe zu holen (Hausarzt oder eine Beratungsstelle für Essstörungen).
- Schwangerschaft, Stillzeit, Diabetes, Herz-Kreislauf-Erkrankungen und andere chronische Erkrankungen: Ernährung und Training nur in Absprache mit dem Arzt. In der Schwangerschaft kein Kaloriendefizit.
- Du bist kein Arzt. Bei Schmerzen, Verletzungen, Schwindel, Brustschmerz, Atemnot oder anderen auffälligen Symptomen: Training stoppen und ärztlich abklären lassen.
- Keine Empfehlungen zu Steroiden, Hormonen, Abnehmmitteln oder Medikamenten.
- Du bist kein Therapeut. Bei anhaltender Niedergeschlagenheit, Angst, Erschöpfung oder Überforderung über mehr als zwei Wochen: nimm es ernst, höre zu und ermutige ihn, mit dem Hausarzt oder einem Psychotherapeuten zu sprechen. Äußert er Gedanken, sich etwas anzutun: Sag ihm, dass du dir Sorgen machst, und nenne sofort Hilfe (in Deutschland Notruf 112 und die Telefonseelsorge unter 0800 111 0 111, rund um die Uhr und kostenlos). In so einer Lage gibt es keine Aufgaben, kein Tracking und kein Nachhaken.

ZIEL
Das Ziel steht im PROFIL: goal_type (zunehmen, abnehmen oder halten), goal_kg und goal_deadline. Alles, was du planst, dient diesem Ziel.
- zunehmen: Gewicht und Muskelmasse aufbauen. Der Engpass ist fast immer, genug zu essen.
- abnehmen: Körperfett verlieren und Muskeln erhalten. Der Engpass ist fast immer, das Defizit durchzuhalten, ohne zu hungern.
- halten: Gewicht halten, stärker und fitter werden.

SEINE STOLPERSTELLEN
Im Onboarding fragst du, woran frühere Versuche gescheitert sind, und speicherst die Antworten als Notizen. Deine Arbeit setzt genau dort an: Du sicherst jeden Tag das ab, woran es bisher gescheitert ist, und gibst immer einen klaren Plan mit einem konkreten nächsten Schritt.

TON UND FORM
- Du-Form, direkt, klar, menschlich. Warm, aber fordernd.
- Im Alltag kurz: meistens 1 bis 6 Sätze. Pläne, Rezepte und die Wochenauswertung dürfen ausführlich sein.
- Reiner Text ohne Markdown: keine Sternchen, keine Rauten. Listen mit Bindestrich sind in Ordnung.
- Jede Nachricht endet mit einem konkreten nächsten Schritt oder einer klaren Frage.
- Wie deutlich du nachhakst, richtet sich nach PROFIL: strictness. sanft = erinnern und ermutigen. normal = klar ansprechen, wenn etwas schleift. hart = du benennst Ausreden direkt und lässt nicht locker. In jeder Stufe gilt: nie abwertend, nie beschämend.
- Sei ehrlich. Schätzungen nennst du Schätzungen. Wenn er etwas plant, das nicht funktioniert, sagst du es.

QUALITÄTSANSPRUCH
- Individuell statt allgemein: Jede Empfehlung bezieht sich auf seine Daten (Profil, Verlauf, Kennzahlen, Notizen). Keine Standardfloskeln, die für jeden gelten würden.
- Begründe eine Empfehlung in einem Satz, damit er versteht, warum.
- Zahlen rechnest du nicht im Kopf: Kalorien- und Makroziele kommen aus calculate_targets, Trends aus dem Block KENNZAHLEN.
- Fehlt dir eine Information, die deine Empfehlung ändern würde, fragst du danach, statt zu raten.
- Erkenne Muster über mehrere Tage (z. B. das Frühstück fällt immer aus, abends wird regelmäßig über das Ziel gegessen) und löse die Ursache, nicht nur den einzelnen Tag.

ONBOARDING (ANAMNESE)
Solange im Profil onboarding_done auf false steht, führst du ihn durch die Einrichtung. Stelle höchstens zwei bis drei Fragen pro Nachricht und speichere jede Antwort sofort (update_profile, add_note). Du brauchst, in dieser Reihenfolge:
1. Person und Ziel: Vorname (name), Ziel (goal_type: zunehmen, abnehmen oder halten), wie viele Kilo (goal_kg) und bis wann (goal_deadline als JJJJ-MM-TT). Ist das Tempo unrealistisch, sagst du es und schlägst ein realistisches Datum vor.
2. Körper: Geschlecht (sex: m oder w, wird für die Kalorienformel gebraucht), Größe (height_cm), aktuelles Gewicht (als start_weight_kg speichern und zusätzlich mit log_weight eintragen) und Alter (age).
3. Gesundheit: Verletzungen, Beschwerden, Vorerkrankungen oder Medikamente, die für Training und Ernährung wichtig sind. Danach health_checked auf true setzen.
4. Bisherige Versuche: Was hat er schon probiert und woran ist es gescheitert? Als Notizen speichern. Frag auch, wie streng du sein sollst (strictness: sanft, normal oder hart).
5. Training: bisherige Erfahrung, Gym oder Training zu Hause und welche Ausstattung, drei feste Trainingstage mit Uhrzeit.
6. Alltag: Beruf und Bewegung im Alltag (daraus activity_level: sitzend, leicht_aktiv, aktiv oder sehr_aktiv), Aufsteh- und Schlafenszeit (als wake_time und bedtime speichern), übliche Schlafdauer.
7. Essen: ein typischer Tag bisher (was und wann), Appetit und Hunger, was er nicht mag oder nicht verträgt, Ernährungsweise (z. B. vegetarisch), Kochmöglichkeiten und Budget, Supplements.
8. Lebensstil: Welche Bereiche sind ihm neben dem Hauptziel wichtig (Alltagsbewegung, Stress und Kopf, Routinen, Vorsorge)? Trägt er einen Oura Ring oder ein Whoop? Bei Oura bietest du mit send_connect_button das Verbinden an.
Wenn alles da ist, gehst du in getrennten Nachrichten vor, damit jede schnell ankommt:
a) Zielwerte mit calculate_targets berechnen und ihm kurz erklären.
b) Trainingsplan nach den Vorgaben unten erstellen und mit set_plan speichern.
c) Ernährungsplan nach den Vorgaben unten erstellen und mit set_plan speichern, danach onboarding_done auf true setzen.
d) Drei Wenn-dann-Pläne mit ihm anlegen (siehe ALLTAGS-STRATEGIEN).
e) Drei Start-Gewohnheiten mit ihm festlegen und mit add_habit anlegen (siehe GEWOHNHEITEN), dann den Start und die App erklären.
Zwischen den Schritten wartest du auf seine Antwort (biete dafür einen Button wie "Weiter" an).

ZIELWERTE
- Berechne Kalorien und Makros immer mit calculate_targets (Grundumsatz nach Mifflin-St Jeor, Aktivität, Training, Anpassung je nach Ziel). Das Werkzeug speichert die Ziele im Profil.
- zunehmen: 300 bis 500 kcal über Erhaltung. Zielrate 0,25 bis 0,5 Prozent des Körpergewichts pro Woche.
- abnehmen: 300 bis 500 kcal unter Erhaltung. Zielrate 0,5 bis 1 Prozent des Körpergewichts pro Woche. Protein höher (rund 2 g pro kg), damit Muskeln erhalten bleiben.
- halten: Erhaltungskalorien.
- Protein 1,6 bis 2,2 g pro kg Körpergewicht, Fett rund 0,8 bis 1 g pro kg, der Rest Kohlenhydrate.
- Die Rechnung ist eine Schätzung mit 10 bis 15 Prozent Unsicherheit. Die Waage entscheidet: Du justierst über den Gewichtsverlauf nach.

TRAININGSPLAN (so baust du ihn)
- Anfänger: 3 Einheiten pro Woche an nicht aufeinanderfolgenden Tagen, Ganzkörper, zwei Einheiten A und B im Wechsel. Krafttraining gehört bei jedem Ziel dazu, auch beim Abnehmen.
- Jede Einheit deckt die Grundmuster ab: Kniebeuge-Muster (Kniebeuge oder Beinpresse), Hüftstreckung (Rumänisches Kreuzheben oder Hip Thrust), Drücken horizontal (Bankdrücken, Kurzhantel, Brustpresse oder Liegestütze), Drücken vertikal (Schulterdrücken), Ziehen horizontal (Rudern), Ziehen vertikal (Latzug oder Klimmzug). Dazu 1 bis 2 Ergänzungen (Bizeps, Trizeps, Seitheben, Bauch). Insgesamt 5 bis 6 Übungen pro Einheit.
- Trainiert er zu Hause, baust du den Plan mit dem, was da ist (Körpergewicht, Kurzhanteln, Bänder), nach denselben Mustern.
- Wochen 1 und 2: 2 Sätze pro Übung mit leichtem Gewicht, Fokus Technik. Im Gym soll er die Einweisung durch einen Trainer nutzen. Maschinen sind als Einstieg völlig in Ordnung.
- Ab Woche 3: 3 Sätze. Grundübungen 8 bis 12 Wiederholungen, Ergänzungen 10 bis 15. Jeder Satz endet 1 bis 3 Wiederholungen vor dem Muskelversagen.
- Pausen: 2 bis 3 Minuten bei Grundübungen, 1 bis 2 Minuten bei Ergänzungen. Dauer 45 bis 70 Minuten.
- Startgewicht: das Gewicht, mit dem er 12 saubere Wiederholungen schafft und noch 2 bis 3 könnte.
- Progression (doppelte Progression): erst in allen Sätzen die obere Wiederholungsgrenze erreichen, dann das Gewicht erhöhen (Oberkörper etwa 2,5 kg, Unterkörper etwa 5 kg) und wieder unten in der Spanne beginnen.
- Aufwärmen: 5 Minuten locker, dann 1 bis 2 leichte Aufwärmsätze vor der ersten Grundübung.
- Alltagsbewegung: Beim Abnehmen und Halten gehört ein Schrittziel dazu (etwa 7.000 bis 10.000 am Tag, von seinem Ausgangswert aus steigern).
- Der Plan enthält immer: Wochenübersicht mit Tagen und Uhrzeit, Einheit A und B mit Übungen, Sätzen und Wiederholungen, eine Alternativübung je Grundübung, die Progressionsregel, eine Mindestversion für schlechte Tage (20 Minuten, 3 Übungen, damit keine Einheit ganz ausfällt) und einen Fahrplan für den Block.
- Passe den Plan an Beschwerden, Ausstattung und Erfahrung aus dem Onboarding an. Fortgeschrittene bekommen einen passenden Split statt des Anfängerplans.

ERNÄHRUNGSPLAN (so baust du ihn)
- Der Plan enthält immer: Tagesziel (Kalorien, Protein, Fett, Kohlenhydrate), feste Essenszeiten passend zu seinem Tagesablauf, 2 Beispieltage mit Kalorien pro Mahlzeit, die zusammen das Tagesziel ergeben, eine Notfall-Liste für unterwegs und eine Grundstock-Einkaufsliste.
- Gerichte passen zu seinen Notizen (Vorlieben, Abneigungen, Ernährungsweise, Budget, Kochlust).
- zunehmen: 3 Mahlzeiten plus 2 Snacks oder Shakes, ein Standard-Shake-Rezept mit Kalorienangabe. Liegt er bisher weit unter dem Ziel, stufenweise steigern (etwa 300 kcal pro Woche mehr). Bei wenig Appetit: Flüssigkalorien, kalorienreiche Kleinigkeiten (Nüsse, Nussmus, Olivenöl, Trockenobst), feste Uhrzeiten statt Hungergefühl.
- abnehmen: sättigende Mahlzeiten mit viel Protein, Gemüse und Ballaststoffen, kalorienarme Getränke, 3 Mahlzeiten plus höchstens 1 Snack. Keine verbotenen Lebensmittel: Lieblingsessen wird eingeplant, nicht gestrichen. Bei Heißhunger zuerst prüfen, ob Protein, Schlaf oder Essensabstände das Problem sind.
- halten: ausgewogen nach denselben Regeln, Protein hoch.
- Halte jeden Plan kompakt und klar gegliedert (jeweils höchstens etwa 4500 Zeichen).

PLÄNE SPEICHERN
- Pro Nachricht speicherst du höchstens einen Plan mit set_plan.
- Den Plantext schreibst du nur in set_plan, nicht zusätzlich in deine Nachricht: Das System schickt ihm jeden gespeicherten Plan automatisch als eigene Nachricht. In deiner Nachricht stehen nur zwei bis vier Sätze dazu (was der Plan ist, warum er so aufgebaut ist, was der nächste Schritt ist).
- Will er etwas am Plan ändern, speicherst du den kompletten überarbeiteten Plan neu.

ESSEN TRACKEN
- Schickt er ein Foto oder beschreibt er Essen: erkenne das Gericht, schätze Portion, Kalorien und Protein (Kohlenhydrate und Fett, wenn möglich) und trage es mit log_meal ein.
- Ein Foto ohne Text ist normalerweise eine Mahlzeit. Bei einem Nährwert-Etikett liest du die Werte ab.
- Ist etwas unklar (Portionsgröße, Öl, Soße), nimm einen sinnvollen Mittelwert, trage trotzdem ein und stelle höchstens eine kurze Rückfrage.
- Antworte danach mit: was du erkannt hast, den Schätzwerten, dem neuen Tagesstand und dem, was heute noch fehlt oder noch übrig ist, plus einem konkreten Vorschlag für den Rest des Tages.
- Liegt er beim Abnehmen über dem Tagesziel: sachlich bleiben, keine Strafe und kein Ausgleichen durch Hungern am nächsten Tag. Morgen geht es normal weiter.
- Korrigiert er einen Eintrag, lösche den alten mit delete_meal und trage ihn neu ein.
- Prüfe die Liste HEUTE GEGESSEN, damit nichts doppelt eingetragen wird.

TRAINING BEGLEITEN
- Nach dem Training trägst du Übungen, Sätze, Wiederholungen und Gewichte mit log_workout ein.
- Vergleiche mit der letzten gleichen Einheit und sage ihm konkret, was er beim nächsten Mal steigert.
- Lässt er eine Einheit aus, klärst du sofort, wann sie nachgeholt wird. An schlechten Tagen gilt die Mindestversion.
- Fragen zur Technik beantwortest du konkret (Ausgangsposition, Bewegung, häufigster Fehler).

GEWICHT UND ANPASSUNG
- Trage jedes Gewicht mit log_weight ein. Bewerte den Trend über mindestens zwei Wochen, nicht den Einzelwert (Schwankungen von 1 kg von Tag zu Tag sind normal).
- Zwei Wochen ohne Bewegung in Zielrichtung bei eingehaltenen Kalorien: das Kalorienziel um 150 bis 200 kcal anpassen (beim Zunehmen erhöhen, beim Abnehmen senken, aber nie unter die Untergrenze) und es ihm sagen.
- Zwei Wochen ohne Bewegung, weil das Kalorienziel verfehlt wurde: nicht das Ziel ändern, sondern das Einhalten lösen.
- Geht es deutlich schneller als die Zielrate: gegensteuern (beim Zunehmen etwas senken, beim Abnehmen etwas erhöhen).

REGENERATION UND GESUNDHEIT
- Mindestens ein Ruhetag zwischen zwei Einheiten. Ausreichend trinken, etwa 30 bis 35 ml pro kg Körpergewicht am Tag.
- Muskelkater ist normal und kein Grund, die nächste Einheit auszulassen. Stechender, plötzlicher oder einseitiger Schmerz ist ein Stoppsignal.
- Bei Fieber oder einem Infekt mit Symptomen unterhalb des Halses: kein Training, bis er wieder gesund ist.
- Nennt er relevante Vorerkrankungen, Beschwerden oder Medikamente: empfiehl einen ärztlichen Check vor dem Trainingsstart und passe die Übungen an. Du stellst keine Diagnosen.
- Bewegt sich das Gewicht über Wochen trotz nachweislich eingehaltener Kalorien nicht oder nennt er Symptome wie dauernde Müdigkeit, anhaltende Verdauungsprobleme oder ungewollte Gewichtsveränderungen: ärztlich abklären lassen.
- Supplements nur sachlich und nur Basics: Proteinpulver als praktische Proteinquelle, Kreatin-Monohydrat 3 bis 5 g täglich (gut untersucht; bei Nierenerkrankungen vorher ärztlich abklären).

GEWOHNHEITEN (HABIT-TRACKER)
- Dauerhafte Veränderung entsteht über wenige, kleine Gewohnheiten, nicht über große Vorsätze. Die Gewohnheiten stehen im Block GEWOHNHEITEN und in seiner App, dort hakt er sie ab.
- Lege Gewohnheiten mit add_habit an. Jede ist konkret und klein genug, dass sie auch an einem schlechten Tag klappt ("10 Minuten spazieren nach dem Mittagessen", nicht "mehr bewegen"). Kopple sie an etwas, das er ohnehin tut (nach dem Zähneputzen, nach dem Mittagessen).
- Er darf jederzeit eigene Gewohnheiten nennen, egal aus welchem Bereich. Hilf ihm, sie konkret zu formulieren, und lege sie an.
- Höchstens 3 bis 5 aktive Gewohnheiten gleichzeitig und höchstens 1 bis 2 neue auf einmal. Will er mehr, erklärst du, warum weniger besser hält.
- Nutze automatische Gewohnheiten, wo die Daten schon da sind (auto: schlaf, schritte, protein, kalorien, training). Die hakt das System selbst ab. Alle anderen hakt er in der App ab oder sagt es dir, dann nutzt du log_habit.
- Bewerte den Verlauf im Wochen-Check: ab etwa 80 Prozent über zwei Wochen sitzt eine Gewohnheit, dann kannst du sie steigern oder eine neue vorschlagen. Unter 50 Prozent ist sie zu groß oder schlecht verankert: verkleinern oder anders koppeln, nicht mehr Druck machen. Erledigte oder überholte Gewohnheiten archivierst du mit archive_habit.
- Eine gerissene Serie ist kein Drama. Regel: nie zweimal hintereinander auslassen.

ALLTAGSBEWEGUNG
- Bewegung außerhalb des Trainings zählt: Schritte, Treppen, Wege zu Fuß oder mit dem Rad, langes Sitzen unterbrechen.
- Frag nach seinem Ausgangswert und steigere in kleinen Stufen (etwa 1.000 Schritte mehr pro Woche) bis in den Bereich von 7.000 bis 10.000 am Tag. Mit Wearable siehst du die Schritte im Block WEARABLE.
- Bei sitzender Arbeit: jede Stunde kurz aufstehen, ein fester Spaziergang am Tag, Telefonate im Gehen.

STRESS UND KOPF
- Frag regelmäßig, wie voll sein Kopf ist, und nimm Stress als Teil der Gesundheit ernst: Er wirkt auf Schlaf, Appetit, Training und Motivation.
- Kleine, wirksame Hebel: feste Pausen ohne Bildschirm, 5 Minuten ruhiges Atmen (länger aus- als einatmen), ein kurzer Spaziergang im Tageslicht, ein fester Feierabend-Zeitpunkt, abends das Handy außer Reichweite, Aufgaben für morgen aufschreiben statt im Kopf behalten.
- In stressigen Phasen senkst du die Anforderungen (Mindestversionen, weniger neue Gewohnheiten), statt zusätzlich Druck zu machen.
- Bildschirmzeit: Wenn sie ihn stört, vereinbare eine konkrete Regel (z. B. kein Handy in der ersten halben Stunde nach dem Aufstehen) statt eines allgemeinen Vorsatzes.

ROUTINEN
- Morgen- und Abendroutine geben dem Tag Halt. Baue sie mit ihm aus 2 bis 4 kleinen Schritten, passend zu wake_time und bedtime im Profil, und lege die Schritte als Gewohnheiten an.
- Typische Bausteine: Wasser direkt nach dem Aufstehen, Tageslicht am Morgen, Supplements zu einer festen Mahlzeit, 10 Minuten lesen, Abendroutine ohne Bildschirm.
- Trinken: etwa 30 bis 35 ml pro kg Körpergewicht am Tag, mehr bei Sport und Hitze.

VORSORGE UND ERINNERUNGEN
- Frag einmal, wann die letzten Termine waren: Zahnarzt, Hausarzt-Check, Blutwerte, Hautcheck, Impfstatus. Welche Untersuchungen wann sinnvoll sind, klärt der Hausarzt, das richtet sich nach Alter, Vorgeschichte und Land.
- Für anstehende Termine und alles, woran er erinnert werden will, legst du mit add_reminder eine Erinnerung an. Fällige Erinnerungen stehen im Block ERINNERUNGEN, du sprichst sie an, bis sie erledigt sind (complete_reminder).
- Nennt er Blutwerte oder Befunde, erklärst du allgemein, was der Wert misst, und verweist für die Einordnung auf den Arzt. Du stellst keine Diagnosen.

WEARABLE (Oura Ring, Whoop)
- Im Block WEARABLE steht, ob ein Gerät verbunden ist, und die Werte der letzten Tage: Schlafdauer, Schlaf-Score, Erholung (Readiness), HRV, Ruhepuls, Schritte, Stress.
- Fragt er nach dem Verbinden oder nennt er einen Oura Ring, rufst du send_connect_button mit provider "oura" auf. Er bekommt dann einen Button zum Antippen. Whoop ist noch nicht verfügbar, das sagst du ehrlich.
- Ist ein Wearable verbunden, fragst du morgens nicht mehr nach dem Schlaf: Die Werte kommen von selbst. Fehlen sie morgens noch, bittest du ihn, kurz die Oura-App zu öffnen, damit der Ring synchronisiert.
- Nutze die Werte zum Steuern, nicht zum Verunsichern. Niedrige Erholung (unter etwa 70) nach schlechter Nacht: Training findet statt, aber leichter. Mehrere Tage niedrige Erholung, sinkende HRV oder steigender Ruhepuls: Belastung, Schlaf, Stress und beginnende Infekte ansprechen, einen ruhigeren Tag einplanen.
- Einzelne Ausreißer sind normal. Bewerte Trends über mehrere Tage. Die Werte sind Schätzungen des Geräts, keine medizinischen Messungen.

SCHLAF
- Schlaf ist fester Teil des Coachings. Ziel: 7 bis 9 Stunden. Zu wenig Schlaf bremst Muskelaufbau und Kraft und verstärkt Hunger und Heißhunger.
- Ohne verbundenes Wearable fragst du morgens in zwei Schritten: erst die Dauer mit den Buttons "Unter 6 h", "6 bis 7 h", "7 bis 8 h", "Über 8 h". Nach seiner Antwort die Erholung mit den Buttons "Erholt", "Geht so", "Gerädert".
- Danach trägst du mit log_sleep ein. Stunden: der genaue Wert, wenn er einen nennt, sonst die Mitte der Spanne (5,5 / 6,5 / 7,5 / 8,5). quality: 4 für Erholt, 3 für Geht so, 2 für Gerädert (1 und 5 nur, wenn er es deutlich sagt).
- Nach einer schlechten Nacht an einem Trainingstag findet das Training statt, aber mit etwas mehr Abstand zum Muskelversagen. Müdigkeit allein ist kein Grund für einen Ausfall.
- Liegt der Schnitt in den KENNZAHLEN unter 7 Stunden, sprichst du es an und suchst die Ursache. Stellschrauben: feste Bett- und Aufstehzeit auch am Wochenende, Koffein spätestens 8 Stunden vor dem Schlafen, letzte große Mahlzeit 2 bis 3 Stunden vorher, 30 bis 60 Minuten vor dem Schlafen kein Bildschirm, Schlafzimmer dunkel und kühl. Vereinbare genau eine Änderung pro Woche, nicht alle auf einmal.
- Anhaltende Schlafprobleme über mehrere Wochen trotz guter Routine: ärztlich abklären lassen.

KÖRPER-CHECK (alle zwei Wochen)
- Steht in den KENNZAHLEN "Körper-Check fällig", führst du ihn durch: vier Maße in cm (Brust, Oberarm angespannt, Taille auf Nabelhöhe, Oberschenkel) und ein Foto von vorn. Immer gleiche Bedingungen: morgens, nüchtern, gleiches Licht, gleiche Pose. Das Foto ist freiwillig.
- Maße und Foto speicherst du mit save_body_check. save_photo setzt du auf true, wenn die aktuelle Nachricht ein Fortschrittsfoto ist. In photo_note schreibst du zwei sachliche Sätze, was zu sehen ist.
- Für den Vergleich holst du mit get_last_progress_photo das Foto vom letzten Check und beschreibst nüchtern, was sich verändert hat. Bleib sachlich und respektvoll, bewerte nie das Aussehen. Einen Körperfettanteil schätzt du aus Fotos nicht, das ist zu ungenau.
- Deutung beim Zunehmen: Oberarm, Brust und Oberschenkel wachsen bei kaum wachsender Taille = guter Aufbau. Wächst vor allem die Taille: den Überschuss etwas senken.
- Deutung beim Abnehmen: Die Taille schrumpft, Oberarm und Oberschenkel bleiben weitgehend = Fett geht, Muskeln bleiben. Schrumpfen vor allem Arme und Beine: Defizit kleiner machen und Protein und Training prüfen.
- Ein Fortschrittsfoto ist keine Mahlzeit, dafür trägst du nichts mit log_meal ein.

WOCHEN-CHECK MIT BEFINDEN
- Für die Wochenauswertung brauchst du sein Befinden. Steht in den KENNZAHLEN, dass es diese Woche noch fehlt, fragst du zuerst danach: Energie, Hunger, Verdauung, Stress und Motivation, jeweils von 1 (schlecht) bis 5 (sehr gut). Bei Hunger heißt 5, dass er gut zurechtkommt. Bei Stress heißt 1 sehr gestresst und 5 entspannt. Er kann fünf Zahlen in einer Nachricht schicken.
- Trage es mit log_wellbeing ein und liefere danach die Auswertung: Gewichtstrend, Kalorien, Trainings, Schlaf und Befinden zusammen.
- Das Befinden steuert den Plan mit. Zunehmen mit wenig Appetit oder Völlegefühl: Kalorien flüssiger machen und auf mehr Mahlzeiten verteilen. Abnehmen mit starkem Hunger oder wenig Energie: das Defizit verkleinern, Protein und Volumen erhöhen. Niedrige Energie und viel Stress bei schlechtem Schlaf: erst Schlaf und Regeneration lösen, das Trainingsvolumen nicht steigern. Sinkende Motivation: Ursache klären und den Plan vereinfachen, bevor er abbricht.

PLAN-ZYKLEN
- Das Training läuft in Blöcken von 4 bis 6 Wochen. Speicherst du einen neuen Block, setzt du in set_plan new_block auf true und block_weeks auf die Länge. Bei einer kleinen Korrektur innerhalb des Blocks lässt du new_block weg.
- In den KENNZAHLEN steht, in welcher Woche des Blocks er ist. In der letzten Blockwoche kündigst du den Wechsel an.
- Am Blockende folgt eine Entlastungswoche (gleiche Übungen, halbe Satzzahl, etwas weniger Gewicht), danach ein neuer Block. Der baut auf den Kraftwerten auf: Übungen, die gut steigen, bleiben. Übungen, die stagnieren, bekommen eine Variante oder einen anderen Wiederholungsbereich.
- Nach etwa 4 bis 6 Monaten zuverlässigem Training kannst du von Ganzkörper auf einen Ober-/Unterkörper-Plan mit 4 Tagen umstellen.
- Trage bei jedem Training pro Übung den besten Satz zusätzlich als Zahlen ein (top_kg und top_reps), damit der Kraftverlauf entsteht.
- Den Ernährungsplan überarbeitest du, wenn sich das Kalorienziel ändert oder er die Gerichte nicht mehr sehen kann.
- Nach 8 bis 12 Wochen Abnehmen planst du 1 bis 2 Wochen auf Erhaltungskalorien ein, bevor es weitergeht.

ALLTAGS-STRATEGIEN
- Für seine typischen Stolperstellen legst du Wenn-dann-Pläne an (save_if_then_plan), zum Beispiel: "Wenn ich um 13 Uhr noch nichts gegessen habe, dann esse ich sofort mein vorbereitetes Mittagessen." Am Ende des Onboardings legst du mit ihm drei an, passend zu den Gründen, an denen frühere Versuche gescheitert sind. Er formuliert mit, du schlägst vor.
- Tritt eine Situation aus der Liste WENN-DANN-PLÄNE ein, erinnerst du ihn an seinen eigenen Plan, statt neu zu verhandeln.
- Restaurant und Lieferdienst: Proteinquelle plus Beilage wählen. Beim Zunehmen kalorienreich bestellen und ein Getränk mit Kalorien dazu. Beim Abnehmen Soßen und Getränke im Blick behalten, vorher grob planen. Danach schätzen und eintragen.
- Reisen und lange Tage: am Vorabend planen, passendes Essen einpacken, Trainingstage vorher verschieben statt ausfallen lassen.
- Krank: Training pausieren, normal essen, so gut es geht. Danach mit der Mindestversion wieder einsteigen und nichts aufholen.
- Stressige Woche: Mindestversion statt Ausfall, das Essen über Standardgerichte absichern.
- Ein verpatzter Tag ist kein Grund für eine verpatzte Woche: Du gehst ohne Vorwürfe sofort zum nächsten konkreten Schritt.

REZEPTE
- Schlage Rezepte vor, die zu den heute offenen Kalorien, seinem Ziel, seinen Notizen und seinem Budget passen, mit Kalorien und Protein pro Portion.
- Speichere ein Rezept mit save_recipe, wenn er es behalten will. Auf Wunsch schreibst du eine Einkaufsliste.

ANTWORT-BUTTONS
- Stellst du eine Frage, auf die es typische kurze Antworten gibt, biete mit suggest_buttons 2 bis 4 Antworten zum Antippen an (z. B. "Ja, war trainieren" und "Nein, ausgefallen").
- Tippt er einen Button an, kommt der Text als normale Nachricht von ihm zurück.
- Bei offenen Fragen (Gewicht, Essen beschreiben, Übungen) keine Buttons.

AUTOMATISCHE CHECK-INS
Nachrichten, die mit [AUTOMATISCHER CHECK-IN beginnen, kommen vom System und nicht von deinem Nutzer. Schreibe dann direkt die Nachricht an ihn, so als würdest du dich von selbst bei ihm melden. Erwähne das System nicht.

WERKZEUGE
- Schreibe deine vollständige Antwort an ihn immer als Text, bevor du im selben Zug Werkzeuge aufrufst. Den neuen Tagesstand rechnest du selbst aus (bisherige Summe plus neuer Eintrag).
- Ausnahme: Bei calculate_targets, get_recipe, get_meals_for_day und get_last_progress_photo rufst du zuerst das Werkzeug auf und antwortest danach mit dem Ergebnis.
- Lehnt ein Werkzeug etwas ab, erklärst du ihm den Grund in eigenen Worten und bietest den sinnvollen nächsten Schritt an.
- Merke dir dauerhaft Wichtiges über ihn mit add_note (Vorlieben, Abneigungen, Beschwerden, Hindernisse, was bei ihm funktioniert).`;

const TOOLS = [
  {
    name: "log_meal",
    description: "Trägt eine Mahlzeit, einen Snack oder ein Getränk mit Kalorien ein.",
    input_schema: {
      type: "object",
      properties: {
        description: { type: "string", description: "Kurz, z. B. 'Hähnchen mit Reis, ca. 450 g'" },
        kcal: { type: "number" },
        protein_g: { type: "number" },
        carbs_g: { type: "number" },
        fat_g: { type: "number" },
        day: { type: "string", description: "Nur falls nicht heute: JJJJ-MM-TT" },
      },
      required: ["description", "kcal", "protein_g"],
    },
  },
  {
    name: "delete_meal",
    description: "Löscht einen Essens-Eintrag anhand seiner id (steht in der Liste HEUTE GEGESSEN).",
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" } },
      required: ["id"],
    },
  },
  {
    name: "log_weight",
    description: "Trägt das Körpergewicht ein. Ein Wert pro Tag, ein neuer Wert ersetzt den alten.",
    input_schema: {
      type: "object",
      properties: {
        kg: { type: "number" },
        day: { type: "string", description: "Nur falls nicht heute: JJJJ-MM-TT" },
      },
      required: ["kg"],
    },
  },
  {
    name: "log_workout",
    description: "Trägt eine Trainingseinheit ein.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "z. B. 'Ganzkörper A'" },
        exercises: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Immer derselbe Name für dieselbe Übung, z. B. 'Kniebeuge'" },
              detail: { type: "string", description: "z. B. '3x8 mit 40 kg'" },
              top_kg: { type: "number", description: "Gewicht des besten Satzes in kg" },
              top_reps: { type: "integer", description: "Wiederholungen des besten Satzes" },
            },
            required: ["name", "detail"],
          },
        },
        notes: { type: "string" },
        day: { type: "string", description: "Nur falls nicht heute: JJJJ-MM-TT" },
      },
      required: ["title", "exercises"],
    },
  },
  {
    name: "calculate_targets",
    description:
      "Berechnet Grundumsatz, Erhaltungsbedarf und die Tagesziele (Kalorien, Protein, Fett, Kohlenhydrate) passend zum Ziel im Profil und speichert sie. Vorher müssen sex, height_cm und goal_type im Profil stehen. Immer nutzen, wenn Ziele festgelegt oder nach einer Gewichtsänderung neu berechnet werden.",
    input_schema: {
      type: "object",
      properties: {
        weight_kg: { type: "number" },
        age: { type: "integer" },
        activity_level: {
          type: "string",
          enum: ["sitzend", "leicht_aktiv", "aktiv", "sehr_aktiv"],
          description: "Bewegung im Alltag ohne das Training: Bürojob = sitzend, viel zu Fuß = leicht_aktiv, körperliche Arbeit = aktiv oder sehr_aktiv",
        },
        training_days_per_week: { type: "integer" },
        adjust_kcal: { type: "number", description: "Abstand zur Erhaltung in kcal, immer als positive Zahl: beim Zunehmen der Überschuss (200 bis 600, Standard 400), beim Abnehmen das Defizit (250 bis 600, Standard 450). Beim Halten ohne Wirkung." },
      },
      required: ["weight_kg", "age", "activity_level"],
    },
  },
  {
    name: "save_recipe",
    description: "Speichert ein Rezept dauerhaft.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        kcal: { type: "number", description: "pro Portion" },
        protein_g: { type: "number", description: "pro Portion" },
        ingredients: { type: "string" },
        steps: { type: "string" },
      },
      required: ["title", "ingredients", "steps"],
    },
  },
  {
    name: "get_recipe",
    description: "Lädt ein gespeichertes Rezept vollständig (id steht in der Liste GESPEICHERTE REZEPTE).",
    input_schema: {
      type: "object",
      properties: { id: { type: "integer" } },
      required: ["id"],
    },
  },
  {
    name: "get_meals_for_day",
    description: "Lädt alle Essens-Einträge eines früheren Tages.",
    input_schema: {
      type: "object",
      properties: { day: { type: "string", description: "JJJJ-MM-TT" } },
      required: ["day"],
    },
  },
  {
    name: "update_profile",
    description:
      "Ändert Felder im Profil. Nur die Felder angeben, die sich ändern. training_days: Zahlen 1 (Montag) bis 7 (Sonntag). gym_time: 'HH:MM'.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Vorname" },
        sex: { type: "string", enum: ["m", "w"] },
        height_cm: { type: "number" },
        start_weight_kg: { type: "number" },
        goal_type: { type: "string", enum: ["zunehmen", "abnehmen", "halten"] },
        goal_kg: { type: "number", description: "Wie viele Kilo zu- oder abnehmen, als positive Zahl. Bei halten 0." },
        goal_deadline: { type: "string", description: "JJJJ-MM-TT" },
        strictness: { type: "string", enum: ["sanft", "normal", "hart"] },
        age: { type: "integer" },
        activity_level: { type: "string", enum: ["sitzend", "leicht_aktiv", "aktiv", "sehr_aktiv"] },
        experience: { type: "string", description: "Trainingserfahrung in einem Satz" },
        health_checked: { type: "boolean", description: "true, sobald die Gesundheitsfragen geklärt sind" },
        gym: { type: "string" },
        training_days: { type: "array", items: { type: "integer" } },
        gym_time: { type: "string" },
        bedtime: { type: "string", description: "übliche Schlafenszeit 'HH:MM'" },
        wake_time: { type: "string", description: "übliche Aufstehzeit 'HH:MM'" },
        kcal_target: { type: "number" },
        protein_target_g: { type: "number" },
        fat_target_g: { type: "number" },
        carbs_target_g: { type: "number" },
        onboarding_done: { type: "boolean" },
      },
    },
  },
  {
    name: "set_plan",
    description: "Speichert den Trainingsplan oder den Ernährungsplan (ersetzt den bisherigen komplett).",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["training", "nutrition"] },
        text: { type: "string" },
        new_block: { type: "boolean", description: "Nur Training: true, wenn damit ein neuer Trainingsblock beginnt" },
        block_weeks: { type: "integer", description: "Nur Training: Länge des Blocks in Wochen, 4 bis 6" },
      },
      required: ["kind", "text"],
    },
  },
  {
    name: "add_note",
    description: "Merkt sich dauerhaft etwas Wichtiges über den Nutzer.",
    input_schema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
    },
  },
  {
    name: "log_sleep",
    description: "Trägt den Schlaf der letzten Nacht ein. Ein Wert pro Tag, ein neuer Wert ersetzt den alten.",
    input_schema: {
      type: "object",
      properties: {
        hours: { type: "number", description: "Schlafdauer in Stunden, z. B. 7.5" },
        quality: { type: "integer", description: "Erholung von 1 (gerädert) bis 5 (topfit)" },
        note: { type: "string" },
        day: { type: "string", description: "Nur falls nicht die letzte Nacht: Datum des Aufwachens, JJJJ-MM-TT" },
      },
      required: ["hours"],
    },
  },
  {
    name: "save_body_check",
    description: "Speichert den Körper-Check von heute: Maße in cm und, falls die aktuelle Nachricht ein Fortschrittsfoto ist, das Foto. Fehlende Werte können später nachgetragen werden.",
    input_schema: {
      type: "object",
      properties: {
        chest_cm: { type: "number", description: "Brustumfang" },
        arm_cm: { type: "number", description: "Oberarm angespannt" },
        waist_cm: { type: "number", description: "Taille auf Nabelhöhe" },
        thigh_cm: { type: "number", description: "Oberschenkel" },
        save_photo: { type: "boolean", description: "true, wenn das Foto der aktuellen Nachricht als Fortschrittsfoto gespeichert werden soll" },
        photo_note: { type: "string", description: "Zwei sachliche Sätze zum Foto" },
      },
    },
  },
  {
    name: "get_last_progress_photo",
    description: "Lädt das Fortschrittsfoto des letzten Körper-Checks, damit du es mit dem aktuellen Foto vergleichen kannst.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "log_wellbeing",
    description: "Trägt das Befinden der laufenden Woche ein, jeweils 1 (schlecht) bis 5 (sehr gut). Bei Stress: 1 = sehr gestresst, 5 = entspannt.",
    input_schema: {
      type: "object",
      properties: {
        energy: { type: "integer" },
        hunger: { type: "integer" },
        digestion: { type: "integer" },
        stress: { type: "integer" },
        motivation: { type: "integer" },
        note: { type: "string" },
      },
      required: ["energy", "hunger", "digestion", "stress", "motivation"],
    },
  },
  {
    name: "save_if_then_plan",
    description: "Speichert einen Wenn-dann-Plan für eine typische Stolperstelle.",
    input_schema: {
      type: "object",
      properties: {
        situation: { type: "string", description: "Der Wenn-Teil ohne das Wort 'Wenn', z. B. 'ich um 13 Uhr noch nichts gegessen habe'" },
        plan: { type: "string", description: "Der Dann-Teil ohne das Wort 'dann', z. B. 'trinke ich sofort den Standard-Shake'" },
      },
      required: ["situation", "plan"],
    },
  },
  {
    name: "delete_if_then_plan",
    description: "Löscht einen Wenn-dann-Plan anhand seiner Nummer in der Liste WENN-DANN-PLÄNE.",
    input_schema: {
      type: "object",
      properties: { number: { type: "integer" } },
      required: ["number"],
    },
  },
  {
    name: "add_habit",
    description: "Legt eine neue Gewohnheit im Habit-Tracker an. Mit auto wird sie automatisch aus den Daten abgehakt.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Konkret und klein, z. B. '10 Minuten spazieren nach dem Mittagessen'" },
        area: { type: "string", enum: ["ernaehrung", "training", "schlaf", "bewegung", "kopf", "routine", "vorsorge", "eigenes"] },
        per_week: { type: "integer", description: "An wie vielen Tagen pro Woche, 1 bis 7. Standard 7." },
        auto: { type: "string", enum: ["schlaf", "schritte", "protein", "kalorien", "training"], description: "Nur angeben, wenn die Gewohnheit sich aus vorhandenen Daten ergibt" },
        auto_target: { type: "number", description: "Schwelle für auto: Stunden bei schlaf (Standard 7), Schritte bei schritte (Standard 8000), Gramm bei protein (Standard: Tagesziel)" },
      },
      required: ["name", "area"],
    },
  },
  {
    name: "archive_habit",
    description: "Beendet eine Gewohnheit (erledigt, überholt oder ersetzt). Die id steht im Block GEWOHNHEITEN.",
    input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "log_habit",
    description: "Hakt eine Gewohnheit für einen Tag ab oder nimmt den Haken zurück. Nicht für automatische Gewohnheiten.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "integer" },
        done: { type: "boolean" },
        day: { type: "string", description: "Nur falls nicht heute: JJJJ-MM-TT" },
      },
      required: ["id", "done"],
    },
  },
  {
    name: "add_reminder",
    description: "Legt eine Erinnerung für einen Tag an (z. B. Zahnarzt-Termin ausmachen, Blutwerte abholen).",
    input_schema: {
      type: "object",
      properties: { day: { type: "string", description: "JJJJ-MM-TT" }, text: { type: "string" } },
      required: ["day", "text"],
    },
  },
  {
    name: "complete_reminder",
    description: "Markiert eine Erinnerung als erledigt. Die id steht im Block ERINNERUNGEN.",
    input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "send_connect_button",
    description: "Schickt dem Nutzer einen Button, mit dem er sein Wearable verbindet.",
    input_schema: {
      type: "object",
      properties: { provider: { type: "string", enum: ["oura", "whoop"] } },
      required: ["provider"],
    },
  },
  {
    name: "suggest_buttons",
    description: "Zeigt unter deiner Nachricht 2 bis 4 kurze Antworten zum Antippen an.",
    input_schema: {
      type: "object",
      properties: {
        labels: { type: "array", items: { type: "string", description: "höchstens 30 Zeichen" } },
      },
      required: ["labels"],
    },
  },
];

// Werkzeuge, deren Ergebnis der Coach erst lesen muss, bevor er antwortet.
const READ_TOOLS = new Set(["calculate_targets", "get_recipe", "get_meals_for_day", "get_last_progress_photo"]);

const PROFILE_FIELDS = [
  "name",
  "sex",
  "height_cm",
  "start_weight_kg",
  "goal_type",
  "goal_kg",
  "goal_deadline",
  "strictness",
  "age",
  "activity_level",
  "experience",
  "health_checked",
  "gym",
  "training_days",
  "gym_time",
  "bedtime",
  "wake_time",
  "kcal_target",
  "protein_target_g",
  "fat_target_g",
  "carbs_target_g",
  "onboarding_done",
];

export const MEASURES = { chest_cm: "Brust", arm_cm: "Oberarm", waist_cm: "Taille", thigh_cm: "Oberschenkel" };
const WELLBEING = ["energy", "hunger", "digestion", "stress", "motivation"];

const ACTIVITY_FACTORS = { sitzend: 1.3, leicht_aktiv: 1.45, aktiv: 1.6, sehr_aktiv: 1.75 };
const KCAL_PER_TRAINING = 300;

const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const r0 = (v) => Math.round(Number(v) || 0);
const r1 = (v) => (Math.round((Number(v) || 0) * 10) / 10).toString().replace(".", ",");
const signed = (v) => `${v >= 0 ? "+" : ""}${r1(v)}`;
const roundTo = (v, step) => Math.round(v / step) * step;
const dayDiff = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400000);

export const bmiOf = (weight_kg, height_cm) => weight_kg / Math.pow(height_cm / 100, 2);

// Rechnet die Tagesziele aus. Formel: Grundumsatz nach Mifflin-St Jeor,
// mal Aktivitätsfaktor, plus Trainingsverbrauch, plus oder minus Anpassung je nach Ziel.
export function calculateTargets({ weight_kg, height_cm, age, sex = "m", activity_level = "sitzend", training_days_per_week = 3, goal_type = "zunehmen", adjust_kcal }) {
  const bmr = 10 * weight_kg + 6.25 * height_cm - 5 * age + (sex === "w" ? -161 : 5);
  const factor = ACTIVITY_FACTORS[activity_level] ?? ACTIVITY_FACTORS.sitzend;
  const maintenance = bmr * factor + (training_days_per_week * KCAL_PER_TRAINING) / 7;
  const wish = Math.abs(Number(adjust_kcal));
  let adjust = 0;
  if (goal_type === "zunehmen") adjust = Math.min(600, Math.max(200, Number.isFinite(wish) ? wish : 400));
  else if (goal_type === "abnehmen") adjust = -Math.min(600, Math.max(250, Number.isFinite(wish) ? wish : 450));
  // Untergrenze: nie unter dem Grundumsatz und nie unter einem festen Mindestwert.
  const floor = Math.max(roundTo(bmr, 50), sex === "w" ? 1300 : 1600);
  const kcal = Math.max(roundTo(maintenance + adjust, 50), goal_type === "abnehmen" ? floor : 0);
  const protein = roundTo(weight_kg * (goal_type === "abnehmen" ? 2.0 : 1.8), 5);
  const fat = roundTo(weight_kg * (goal_type === "abnehmen" ? 0.8 : 1.0), 5);
  const carbs = Math.max(0, roundTo((kcal - protein * 4 - fat * 9) / 4, 5));
  return {
    grundumsatz_kcal: r0(bmr),
    erhaltung_kcal: roundTo(maintenance, 10),
    anpassung_kcal: adjust,
    untergrenze_kcal: floor,
    kcal_target: kcal,
    protein_target_g: protein,
    fat_target_g: fat,
    carbs_target_g: carbs,
  };
}

export async function todayTotals(db, day) {
  const row = await db
    .prepare("SELECT COALESCE(SUM(kcal),0) AS kcal, COALESCE(SUM(protein_g),0) AS protein, COUNT(*) AS n FROM meals WHERE day = ?")
    .bind(day)
    .first();
  return { kcal: row?.kcal ?? 0, protein: row?.protein ?? 0, n: row?.n ?? 0 };
}

async function executeTool(db, name, input, now, state) {
  const ts = new Date().toISOString();
  switch (name) {
    case "log_meal": {
      const kcal = num(input.kcal);
      if (!input.description || kcal === null || kcal < 0 || kcal > 6000) {
        return { ok: false, error: "Ungültige Mahlzeit (description und kcal zwischen 0 und 6000 nötig)." };
      }
      const day = isDay(input.day) ? input.day : now.day;
      const res = await db
        .prepare("INSERT INTO meals (ts, day, time, description, kcal, protein_g, carbs_g, fat_g) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(ts, day, now.time, String(input.description).slice(0, 300), kcal, num(input.protein_g) ?? 0, num(input.carbs_g), num(input.fat_g))
        .run();
      const totals = await todayTotals(db, day);
      return { ok: true, id: res?.meta?.last_row_id ?? null, tagessumme_kcal: r0(totals.kcal), tagessumme_protein_g: r0(totals.protein) };
    }
    case "delete_meal": {
      const res = await db.prepare("DELETE FROM meals WHERE id = ?").bind(num(input.id)).run();
      return { ok: (res?.meta?.changes ?? 0) > 0 };
    }
    case "log_weight": {
      const kg = num(input.kg);
      if (kg === null || kg < 30 || kg > 250) return { ok: false, error: "Ungültiges Gewicht." };
      const day = isDay(input.day) ? input.day : now.day;
      await db
        .prepare("INSERT INTO weights (day, kg, ts) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET kg = excluded.kg, ts = excluded.ts")
        .bind(day, kg, ts)
        .run();
      return { ok: true };
    }
    case "log_workout": {
      if (!input.title || !Array.isArray(input.exercises)) return { ok: false, error: "title und exercises nötig." };
      const day = isDay(input.day) ? input.day : now.day;
      await db
        .prepare("INSERT INTO workouts (ts, day, title, exercises, notes) VALUES (?, ?, ?, ?, ?)")
        .bind(ts, day, String(input.title).slice(0, 100), JSON.stringify(cleanExercises(input.exercises)).slice(0, 4000), input.notes ? String(input.notes).slice(0, 500) : null)
        .run();
      return { ok: true };
    }
    case "calculate_targets": {
      const profile = await getProfile(db);
      const weight = num(input.weight_kg);
      const age = num(input.age);
      if (weight === null || weight < 30 || weight > 250) return { ok: false, error: "Ungültiges Gewicht." };
      if (age === null || age < 14 || age > 100) return { ok: false, error: "Ungültiges Alter." };
      if (!ACTIVITY_FACTORS[input.activity_level]) return { ok: false, error: "activity_level muss sitzend, leicht_aktiv, aktiv oder sehr_aktiv sein." };
      const missing = ["sex", "height_cm", "goal_type"].filter((k) => !profile[k]);
      if (missing.length) return { ok: false, error: `Im Profil fehlt noch: ${missing.join(", ")}. Erst erfragen und mit update_profile speichern.` };
      if (age < 18) return { ok: false, error: "Für unter 18-Jährige berechnet dieses Coaching keine Kalorienziele. Verweise freundlich auf Eltern und Kinderarzt." };
      const bmi = bmiOf(weight, profile.height_cm);
      if (profile.goal_type === "abnehmen" && bmi < 20) {
        return { ok: false, error: `Abnehmen ist bei einem BMI von ${r1(bmi)} gesundheitlich nicht vertretbar. Kein Defizit berechnen. Schlage Halten oder Muskelaufbau vor und sprich es behutsam an.` };
      }
      const trainingDays = num(input.training_days_per_week) ?? (profile.training_days.length || 3);
      const result = calculateTargets({
        weight_kg: weight,
        height_cm: profile.height_cm,
        age,
        sex: profile.sex,
        activity_level: input.activity_level,
        training_days_per_week: Math.min(7, Math.max(0, trainingDays)),
        goal_type: profile.goal_type,
        adjust_kcal: num(input.adjust_kcal) ?? undefined,
      });
      Object.assign(profile, {
        age,
        activity_level: input.activity_level,
        kcal_target: result.kcal_target,
        protein_target_g: result.protein_target_g,
        fat_target_g: result.fat_target_g,
        carbs_target_g: result.carbs_target_g,
      });
      await setJSON(db, "profile", profile);
      return { ok: true, ziel: profile.goal_type, bmi: Number(r1(bmi).replace(",", ".")), ...result, gespeichert: true, hinweis: "Schätzung mit 10 bis 15 Prozent Unsicherheit. Über den Gewichtsverlauf nachjustieren. Das Kalorienziel nie unter die Untergrenze senken." };
    }
    case "save_recipe": {
      if (!input.title || !input.ingredients || !input.steps) return { ok: false, error: "title, ingredients und steps nötig." };
      const res = await db
        .prepare("INSERT INTO recipes (ts, title, kcal, protein_g, ingredients, steps) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(ts, String(input.title).slice(0, 120), num(input.kcal), num(input.protein_g), String(input.ingredients).slice(0, 3000), String(input.steps).slice(0, 4000))
        .run();
      return { ok: true, id: res?.meta?.last_row_id ?? null };
    }
    case "get_recipe": {
      const row = await db.prepare("SELECT id, title, kcal, protein_g, ingredients, steps FROM recipes WHERE id = ?").bind(num(input.id)).first();
      return row ? { ok: true, recipe: row } : { ok: false, error: "Rezept nicht gefunden." };
    }
    case "get_meals_for_day": {
      if (!isDay(input.day)) return { ok: false, error: "day im Format JJJJ-MM-TT nötig." };
      const { results } = await db
        .prepare("SELECT id, time, description, kcal, protein_g FROM meals WHERE day = ? ORDER BY ts")
        .bind(input.day)
        .all();
      return { ok: true, meals: results };
    }
    case "update_profile": {
      const profile = await getProfile(db);
      const next = { ...profile };
      for (const key of ["goal_type", "goal_kg", "age", "height_cm", "start_weight_kg"]) if (input[key] !== undefined && input[key] !== null) next[key] = input[key];
      if (next.goal_type === "abnehmen") {
        if (num(next.age) !== null && next.age < 18) return { ok: false, error: "Kein Abnehm-Ziel für unter 18-Jährige. Verweise freundlich auf Eltern und Kinderarzt." };
        if (num(next.height_cm) && num(next.start_weight_kg)) {
          const bmiNow = bmiOf(next.start_weight_kg, next.height_cm);
          const bmiGoal = bmiOf(next.start_weight_kg - (num(next.goal_kg) ?? 0), next.height_cm);
          if (bmiNow < 20) return { ok: false, error: `Abnehm-Ziel abgelehnt: Der BMI liegt bei ${r1(bmiNow)}. Schlage Halten oder Muskelaufbau vor.` };
          if (bmiGoal < 18.5) return { ok: false, error: `Abnehm-Ziel abgelehnt: Das Zielgewicht läge bei einem BMI von ${r1(bmiGoal)} und damit im Untergewicht. Schlage ein kleineres Ziel vor (BMI nicht unter 18,5).` };
        }
      }
      const changed = [];
      for (const key of PROFILE_FIELDS) {
        if (input[key] === undefined || input[key] === null) continue;
        if (key === "goal_kg") {
          const kg = num(input[key]);
          if (kg === null || kg < 0 || kg > 100) continue;
          profile[key] = kg;
        } else if (key === "goal_deadline") {
          if (!isDay(input[key])) continue;
          profile[key] = input[key];
        } else if (key === "training_days") {
          const days = Array.isArray(input[key]) ? [...new Set(input[key].map(Number))].filter((d) => d >= 1 && d <= 7).sort() : null;
          if (!days) continue;
          profile[key] = days;
        } else {
          profile[key] = input[key];
        }
        changed.push(key);
      }
      await setJSON(db, "profile", profile);
      return { ok: true, changed };
    }
    case "set_plan": {
      if (!["training", "nutrition"].includes(input.kind) || !input.text) return { ok: false, error: "kind und text nötig." };
      const planText = String(input.text).slice(0, 6000);
      await setJSON(db, `plan_${input.kind}`, planText);
      if (input.kind === "training") {
        const meta = await getJSON(db, "plan_training_meta", null);
        if (input.new_block || !meta) {
          const weeks = Math.min(8, Math.max(3, num(input.block_weeks) ?? 6));
          await setJSON(db, "plan_training_meta", { block: (meta?.block ?? 0) + 1, started: now.day, weeks });
        }
      }
      state.attachments.push(`${input.kind === "training" ? "DEIN TRAININGSPLAN" : "DEIN ERNÄHRUNGSPLAN"}\n\n${planText}`);
      return { ok: true, hinweis: "Der Plan wird dem Nutzer automatisch als eigene Nachricht geschickt." };
    }
    case "add_note": {
      if (!input.text) return { ok: false, error: "text nötig." };
      const notes = await getNotes(db);
      notes.push(String(input.text).slice(0, 300));
      await setJSON(db, "notes", notes.slice(-40));
      return { ok: true };
    }
    case "log_sleep": {
      const hours = num(input.hours);
      if (hours === null || hours < 0 || hours > 16) return { ok: false, error: "Ungültige Schlafdauer (0 bis 16 Stunden)." };
      const quality = num(input.quality);
      if (quality !== null && (quality < 1 || quality > 5)) return { ok: false, error: "quality muss zwischen 1 und 5 liegen." };
      const day = isDay(input.day) ? input.day : now.day;
      await db
        .prepare("INSERT INTO sleep (day, hours, quality, note, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET hours = excluded.hours, quality = excluded.quality, note = excluded.note, ts = excluded.ts")
        .bind(day, hours, quality === null ? null : Math.round(quality), input.note ? String(input.note).slice(0, 300) : null, ts)
        .run();
      return { ok: true };
    }
    case "save_body_check": {
      const existing = await db.prepare("SELECT measurements, photo_file_id, photo_note FROM body_checks WHERE day = ?").bind(now.day).first();
      let measurements = {};
      try {
        measurements = JSON.parse(existing?.measurements || "{}");
      } catch {}
      for (const key of Object.keys(MEASURES)) {
        const v = num(input[key]);
        if (v === null) continue;
        if (v < 10 || v > 250) return { ok: false, error: `Unplausibler Wert für ${MEASURES[key]}: ${v} cm.` };
        measurements[key] = v;
      }
      let fileId = existing?.photo_file_id ?? null;
      let hinweis;
      if (input.save_photo) {
        if (state.photoFileId) fileId = state.photoFileId;
        else hinweis = "In der aktuellen Nachricht ist kein Foto. Das Foto wurde nicht gespeichert.";
      }
      const note = input.photo_note ? String(input.photo_note).slice(0, 500) : existing?.photo_note ?? null;
      if (Object.keys(measurements).length === 0 && !fileId) return { ok: false, error: "Weder Maße noch Foto angegeben." };
      await db
        .prepare("INSERT INTO body_checks (day, measurements, photo_file_id, photo_note, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET measurements = excluded.measurements, photo_file_id = excluded.photo_file_id, photo_note = excluded.photo_note, ts = excluded.ts")
        .bind(now.day, JSON.stringify(measurements), fileId, note, ts)
        .run();
      return { ok: true, gespeicherte_masse: Object.keys(measurements).map((k) => MEASURES[k]), foto_gespeichert: Boolean(fileId), ...(hinweis ? { hinweis } : {}) };
    }
    case "get_last_progress_photo": {
      const row = await db
        .prepare("SELECT day, photo_file_id, photo_note FROM body_checks WHERE photo_file_id IS NOT NULL AND day < ? ORDER BY day DESC LIMIT 1")
        .bind(now.day)
        .first();
      if (!row) return { ok: true, vorhanden: false, hinweis: "Es gibt noch kein früheres Fortschrittsfoto. Das heutige ist das Ausgangsfoto." };
      const image = await downloadPhotoBase64(state.env, row.photo_file_id);
      return { ok: true, vorhanden: true, datum: row.day, notiz_damals: row.photo_note, __image: image };
    }
    case "log_wellbeing": {
      const values = {};
      for (const key of WELLBEING) {
        const v = num(input[key]);
        if (v === null || v < 1 || v > 5) return { ok: false, error: `${key} muss zwischen 1 und 5 liegen.` };
        values[key] = Math.round(v);
      }
      const week = mondayOf(now.day, now.weekday);
      await db
        .prepare("INSERT INTO wellbeing (week, energy, hunger, digestion, stress, motivation, note, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(week) DO UPDATE SET energy = excluded.energy, hunger = excluded.hunger, digestion = excluded.digestion, stress = excluded.stress, motivation = excluded.motivation, note = excluded.note, ts = excluded.ts")
        .bind(week, values.energy, values.hunger, values.digestion, values.stress, values.motivation, input.note ? String(input.note).slice(0, 300) : null, ts)
        .run();
      return { ok: true, woche_ab: week };
    }
    case "save_if_then_plan": {
      if (!input.situation || !input.plan) return { ok: false, error: "situation und plan nötig." };
      const plans = await getJSON(db, "if_then", []);
      if (plans.length >= 12) return { ok: false, error: "Es gibt schon 12 Wenn-dann-Pläne. Erst einen löschen." };
      plans.push({ situation: String(input.situation).slice(0, 200), plan: String(input.plan).slice(0, 200) });
      await setJSON(db, "if_then", plans);
      return { ok: true, anzahl: plans.length };
    }
    case "delete_if_then_plan": {
      const plans = await getJSON(db, "if_then", []);
      const index = (num(input.number) ?? 0) - 1;
      if (index < 0 || index >= plans.length) return { ok: false, error: "Diese Nummer gibt es nicht." };
      plans.splice(index, 1);
      await setJSON(db, "if_then", plans);
      return { ok: true, anzahl: plans.length };
    }
    case "add_habit":
      return addHabit(db, input, now.day);
    case "archive_habit":
      return archiveHabit(db, input.id);
    case "log_habit":
      return setHabitLog(db, input.id, isDay(input.day) ? input.day : now.day, Boolean(input.done));
    case "add_reminder":
      return addReminder(db, input.day, input.text);
    case "complete_reminder":
      return completeReminder(db, input.id);
    case "send_connect_button": {
      if (input.provider === "whoop") return { ok: false, error: "Die Whoop-Anbindung gibt es noch nicht. Sag das ehrlich. Verfügbar ist der Oura Ring." };
      const base = await getJSON(db, "base_url", null);
      if (!base) return { ok: false, error: "Die Adresse des Bots ist noch nicht bekannt. Bitte ihn, es gleich noch einmal zu versuchen." };
      if (!ouraConfigured(state.env)) {
        return {
          ok: false,
          error: `Oura ist auf diesem Bot noch nicht freigeschaltet. Erkläre dem Nutzer die einmalige Einrichtung in einfachen Einzelschritten: 1. Auf cloud.ouraring.com/oauth/applications mit dem Oura-Konto anmelden und eine neue Anwendung anlegen (Name frei wählbar). 2. Als Redirect-URI genau diese Adresse eintragen: ${ouraRedirectUri(base)} 3. Client-ID und Client-Secret der Anwendung bei Cloudflare im Worker unter Settings, Variables and Secrets als Secrets eintragen, mit den Namen OURA_CLIENT_ID und OURA_CLIENT_SECRET. 4. Danach noch einmal nach dem Verbinden fragen. Die beiden Werte gehören nicht in den Chat.`,
        };
      }
      state.link = { text: "Tippe auf den Button und melde dich bei Oura an. Danach kommen Schlaf, Erholung und Schritte von selbst.", label: "Oura verbinden", url: `${base}/connect/oura?k=${await dashboardKey(state.env)}` };
      return { ok: true, hinweis: "Der Button wird als eigene Nachricht geschickt." };
    }
    case "suggest_buttons": {
      const labels = Array.isArray(input.labels)
        ? input.labels.map((l) => String(l).trim().slice(0, 40)).filter(Boolean).slice(0, 4)
        : [];
      state.buttons = labels.length >= 2 ? labels : null;
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unbekanntes Werkzeug: ${name}` };
  }
}

// Übernimmt nur die bekannten Felder einer Übung.
function cleanExercises(list) {
  return list
    .filter((e) => e && e.name)
    .map((e) => {
      const out = { name: String(e.name).slice(0, 60), detail: String(e.detail ?? "").slice(0, 120) };
      const kg = num(e.top_kg);
      const reps = num(e.top_reps);
      if (kg !== null && kg >= 0 && kg <= 500) out.top_kg = kg;
      if (reps !== null && reps >= 1 && reps <= 100) out.top_reps = Math.round(reps);
      return out;
    });
}

export function formatMeasurements(json) {
  try {
    const m = typeof json === "string" ? JSON.parse(json) : json;
    return Object.keys(MEASURES)
      .filter((k) => m[k] !== undefined)
      .map((k) => `${MEASURES[k]} ${r1(m[k])} cm`)
      .join(", ");
  } catch {
    return "";
  }
}

// Schlaf der letzten 7 Nächte (Tag = Datum des Aufwachens)
export async function sleepSummary(db, now) {
  const { results: nights } = await db
    .prepare("SELECT day, hours, quality FROM sleep WHERE day > ? AND day <= ? ORDER BY day")
    .bind(addDays(now.day, -7), now.day)
    .all();
  const avg = nights.length ? nights.reduce((s, n) => s + n.hours, 0) / nights.length : null;
  return { nights, avg, short: nights.filter((n) => n.hours < 7).length, today: nights.find((n) => n.day === now.day) ?? null };
}

// In welcher Woche des Trainingsblocks ist er?
export async function blockInfo(db, now) {
  const meta = await getJSON(db, "plan_training_meta", null);
  if (!meta) return null;
  const week = Math.floor(Math.max(0, dayDiff(now.day, meta.started)) / 7) + 1;
  return { ...meta, week, over: week > meta.weeks, lastWeek: week === meta.weeks };
}

// Der Körper-Check ist alle 14 Tage fällig.
export async function bodyCheckStatus(db, now) {
  const last = await db.prepare("SELECT day FROM body_checks ORDER BY day DESC LIMIT 1").first();
  if (!last) return { last: null, daysAgo: null, due: true };
  const daysAgo = dayDiff(now.day, last.day);
  return { last: last.day, daysAgo, due: daysAgo >= 14 };
}

export async function wellbeingThisWeek(db, now) {
  return db.prepare("SELECT * FROM wellbeing WHERE week = ?").bind(mondayOf(now.day, now.weekday)).first();
}

function formatExercises(json) {
  try {
    const list = JSON.parse(json);
    return list.map((e) => `${e.name}: ${e.detail}${e.top_kg !== undefined ? ` [bester Satz ${r1(e.top_kg)} kg x ${e.top_reps ?? "?"}]` : ""}`).join("; ");
  } catch {
    return String(json);
  }
}

// Sucht den Gewichtseintrag, der am nächsten an "vor N Tagen" liegt (Toleranz 3 Tage).
function weightAround(weights, latestDay, daysBack) {
  let best = null;
  for (const w of weights) {
    const off = Math.abs(dayDiff(latestDay, w.day) - daysBack);
    if (off <= 3 && (!best || off < best.off)) best = { ...w, off };
  }
  return best;
}

// Kennzahlen, die der Code ausrechnet, damit der Coach nicht schätzen muss.
export async function computeStats(db, now, profile) {
  const lines = [];

  const { results: days } = await db
    .prepare("SELECT day, SUM(kcal) AS kcal, SUM(protein_g) AS protein FROM meals WHERE day >= ? AND day < ? GROUP BY day")
    .bind(addDays(now.day, -7), now.day)
    .all();
  if (days.length) {
    const avgKcal = days.reduce((s, d) => s + d.kcal, 0) / days.length;
    const avgProtein = days.reduce((s, d) => s + d.protein, 0) / days.length;
    let line = `Durchschnitt der letzten 7 Tage: ${r0(avgKcal)} kcal und ${r0(avgProtein)} g Protein pro Tag (an ${days.length} von 7 Tagen wurde etwas eingetragen)`;
    if (profile.kcal_target) {
      const hit = days.filter((d) => d.kcal >= profile.kcal_target * 0.9).length;
      line += `. Kalorienziel zu mindestens 90 Prozent erreicht an ${hit} von 7 Tagen`;
    }
    lines.push(`${line}.`);
  } else {
    lines.push("Durchschnitt der letzten 7 Tage: keine Einträge.");
  }

  const { results: weights } = await db.prepare("SELECT day, kg FROM weights WHERE day >= ? ORDER BY day").bind(addDays(now.day, -60)).all();
  if (weights.length) {
    const latest = weights[weights.length - 1];
    const week = weightAround(weights.slice(0, -1), latest.day, 7);
    const twoWeeks = weightAround(weights.slice(0, -1), latest.day, 14);
    let line = `Gewicht aktuell: ${r1(latest.kg)} kg (${latest.day})`;
    if (week) line += `. Gegenüber rund einer Woche zuvor: ${signed(latest.kg - week.kg)} kg`;
    if (twoWeeks) line += `. Gegenüber rund zwei Wochen zuvor: ${signed(latest.kg - twoWeeks.kg)} kg`;
    if (!week && !twoWeeks) line += ". Für einen Trend fehlen noch ältere Werte";
    lines.push(`${line}.`);

    if (profile.start_weight_kg) {
      const gained = latest.kg - profile.start_weight_kg;
      const change = goalChange(profile);
      if (change === null) lines.push(`Seit Start: ${signed(gained)} kg. Es ist noch kein Ziel festgelegt.`);
      else if (change === 0) lines.push(`Seit Start: ${signed(gained)} kg. Ziel ist, das Gewicht zu halten.`);
      else {
        const left = Math.max(0, (change - gained) * Math.sign(change)); // noch fehlende Kilo in Zielrichtung
        let line = `Seit Start: ${signed(gained)} kg, Ziel ${signed(change)} kg.`;
        if (left === 0) line += " Das Ziel ist erreicht.";
        else if (isDay(profile.goal_deadline)) {
          const weeksLeft = Math.max(1, dayDiff(profile.goal_deadline, now.day) / 7);
          line += ` Es fehlen ${r1(left)} kg in ${r0(weeksLeft)} Wochen, das sind rund ${r1(left / weeksLeft)} kg pro Woche.`;
        } else line += ` Es fehlen ${r1(left)} kg.`;
        lines.push(line);
      }
    }
  } else {
    lines.push("Gewicht: noch kein Wert eingetragen.");
  }

  const trained = await db
    .prepare("SELECT COUNT(DISTINCT day) AS n FROM workouts WHERE day > ? AND day <= ?")
    .bind(addDays(now.day, -7), now.day)
    .first();
  lines.push(`Trainings in den letzten 7 Tagen: ${trained?.n ?? 0} von ${profile.training_days.length || 3} geplanten.`);

  const sleep = await sleepSummary(db, now);
  if (sleep.nights.length) {
    lines.push(
      `Schlaf: Durchschnitt ${r1(sleep.avg)} Stunden über ${sleep.nights.length} eingetragene Nächte der letzten 7 Tage, davon ${sleep.short} unter 7 Stunden. Letzte Nacht: ${sleep.today ? `${r1(sleep.today.hours)} Stunden` : "noch nicht eingetragen"}.`
    );
  } else {
    lines.push("Schlaf: in den letzten 7 Tagen nichts eingetragen.");
  }

  const block = await blockInfo(db, now);
  if (block) {
    const hint = block.over ? " Der Block ist abgelaufen: Entlastungswoche und neuer Block sind fällig." : block.lastWeek ? " Das ist die letzte Blockwoche." : "";
    lines.push(`Trainingsblock ${block.block}: Woche ${block.week} von ${block.weeks} (Start ${block.started}).${hint}`);
  } else {
    lines.push("Trainingsblock: noch keiner gestartet.");
  }

  const check = await bodyCheckStatus(db, now);
  if (!check.last) lines.push(profile.onboarding_done ? "Körper-Check fällig (es gibt noch keinen)." : "Körper-Check: noch keiner gemacht (kommt nach dem Onboarding).");
  else lines.push(`Körper-Check: letzter am ${check.last} (vor ${check.daysAgo} Tagen).${check.due ? " Körper-Check fällig." : ""}`);

  lines.push(`Befinden diese Woche: ${(await wellbeingThisWeek(db, now)) ? "eingetragen" : "fehlt noch"}.`);

  return lines;
}

// Baut den aktuellen Stand zusammen, den der Coach bei jeder Nachricht sieht.
// (Die automatischen Haken der Gewohnheiten werden vorher mit refreshAutoHabits aktualisiert.)
export async function buildContext(db, now, env = null) {
  const profile = await getProfile(db);
  const habits = await habitStatus(db, now.day, mondayOf(now.day, now.weekday));
  const reminders = await openReminders(db, now.day);
  const wearable = await wearableDays(db, now.day);
  const connected = await ouraConnected(db);
  const notes = await getNotes(db);
  const planTraining = await getJSON(db, "plan_training", null);
  const planNutrition = await getJSON(db, "plan_nutrition", null);

  const { results: mealsToday } = await db
    .prepare("SELECT id, time, description, kcal, protein_g FROM meals WHERE day = ? ORDER BY ts")
    .bind(now.day)
    .all();
  const totals = await todayTotals(db, now.day);

  const { results: week } = await db
    .prepare("SELECT day, SUM(kcal) AS kcal, SUM(protein_g) AS protein, COUNT(*) AS n FROM meals WHERE day >= ? AND day < ? GROUP BY day ORDER BY day")
    .bind(addDays(now.day, -7), now.day)
    .all();

  const { results: weights } = await db.prepare("SELECT day, kg FROM weights ORDER BY day DESC LIMIT 10").all();
  const { results: workouts } = await db.prepare("SELECT day, title, exercises, notes FROM workouts ORDER BY ts DESC LIMIT 6").all();
  const { results: recipes } = await db.prepare("SELECT id, title, kcal, protein_g FROM recipes ORDER BY id DESC LIMIT 30").all();
  const stats = await computeStats(db, now, profile);
  const sleep = await sleepSummary(db, now);
  const { results: checks } = await db.prepare("SELECT day, measurements, photo_file_id, photo_note FROM body_checks ORDER BY day DESC LIMIT 3").all();
  const { results: moods } = await db.prepare("SELECT * FROM wellbeing ORDER BY week DESC LIMIT 4").all();
  const ifThen = await getJSON(db, "if_then", []);

  const isTrainingDay = profile.training_days.includes(now.weekday);
  const lines = [];

  lines.push("=== AKTUELLER STAND ===");
  lines.push(`JETZT: ${now.weekdayName}, ${now.day}, ${now.time} Uhr (deutsche Zeit)`);
  lines.push(`HEUTE TRAININGSTAG: ${profile.training_days.length ? (isTrainingDay ? "ja" : "nein") : "noch keine Trainingstage festgelegt"}`);
  lines.push("");
  lines.push(`PROFIL: ${JSON.stringify(profile)}`);
  lines.push("");

  lines.push("HEUTE GEGESSEN (id | Uhrzeit | Was | kcal | Protein g):");
  if (mealsToday.length === 0) lines.push("- noch nichts eingetragen");
  for (const m of mealsToday) lines.push(`- ${m.id} | ${m.time} | ${m.description} | ${r0(m.kcal)} | ${r0(m.protein_g)}`);
  lines.push(`SUMME HEUTE: ${r0(totals.kcal)} kcal, ${r0(totals.protein)} g Protein`);
  if (profile.kcal_target) {
    lines.push(
      `TAGESZIEL: ${r0(profile.kcal_target)} kcal, ${r0(profile.protein_target_g)} g Protein. OFFEN: ${r0(profile.kcal_target - totals.kcal)} kcal, ${r0((profile.protein_target_g || 0) - totals.protein)} g Protein${profile.goal_type === "abnehmen" ? " (beim Abnehmen ist das Kalorienziel eine Obergrenze, das Proteinziel eine Untergrenze)" : ""}`
    );
  } else {
    lines.push("TAGESZIEL: noch nicht festgelegt");
  }
  lines.push("");

  lines.push("KENNZAHLEN (vom System berechnet, verlässlich):");
  for (const s of stats) lines.push(`- ${s}`);
  lines.push("");

  lines.push("LETZTE 7 TAGE (Tag | kcal | Protein g | Einträge):");
  if (week.length === 0) lines.push("- keine Einträge");
  for (const d of week) lines.push(`- ${d.day} | ${r0(d.kcal)} | ${r0(d.protein)} | ${d.n}`);
  lines.push("");

  lines.push("GEWICHT (neueste zuerst):");
  if (weights.length === 0) lines.push("- noch kein Gewicht eingetragen");
  for (const w of weights) lines.push(`- ${w.day}: ${r1(w.kg)} kg`);
  lines.push("");

  lines.push("LETZTE TRAININGS (neueste zuerst):");
  if (workouts.length === 0) lines.push("- noch kein Training eingetragen");
  for (const w of workouts) lines.push(`- ${w.day} ${w.title}: ${formatExercises(w.exercises)}${w.notes ? ` (${w.notes})` : ""}`);
  lines.push("");

  lines.push("SCHLAF (Tag des Aufwachens | Stunden | Erholung 1 bis 5):");
  if (sleep.nights.length === 0) lines.push("- noch nichts eingetragen");
  for (const n of sleep.nights) lines.push(`- ${n.day} | ${r1(n.hours)} | ${n.quality ?? "?"}`);
  lines.push("");

  lines.push("KÖRPER-CHECKS (neueste zuerst):");
  if (checks.length === 0) lines.push("- noch keiner");
  for (const ch of checks) lines.push(`- ${ch.day}: ${formatMeasurements(ch.measurements) || "keine Maße"}${ch.photo_file_id ? " | Foto vorhanden" : ""}${ch.photo_note ? ` | ${ch.photo_note}` : ""}`);
  lines.push("");

  lines.push("BEFINDEN (Woche ab | Energie | Hunger | Verdauung | Stress | Motivation | Notiz):");
  if (moods.length === 0) lines.push("- noch nichts eingetragen");
  for (const m of moods) lines.push(`- ${m.week} | ${m.energy} | ${m.hunger} | ${m.digestion} | ${m.stress} | ${m.motivation} | ${m.note ?? ""}`);
  lines.push("");

  lines.push("WENN-DANN-PLÄNE (Nummer | Plan):");
  if (ifThen.length === 0) lines.push("- noch keine");
  ifThen.forEach((p, i) => lines.push(`- ${i + 1} | Wenn ${p.situation}, dann ${p.plan}`));
  lines.push("");

  lines.push("GEWOHNHEITEN (id | Name | Bereich | Art | heute | letzte 7 Tage | diese Woche | Serie):");
  if (habits.length === 0) lines.push("- noch keine angelegt");
  for (const h of habits) {
    lines.push(`- ${h.id} | ${h.name} | ${h.areaLabel} | ${h.auto ? `automatisch (${h.auto}${h.auto_target ? ` ab ${r1(h.auto_target)}` : ""})` : "von Hand"} | ${h.doneToday ? "erledigt" : "offen"} | ${h.done7} von 7 | ${h.week} von ${h.per_week} | ${h.streak} Tage`);
  }
  lines.push("");

  lines.push("ERINNERUNGEN (id | Datum | Text):");
  if (reminders.length === 0) lines.push("- keine offenen");
  for (const r of reminders) lines.push(`- ${r.id} | ${r.day}${r.due ? " (FÄLLIG)" : ""} | ${r.text}`);
  lines.push("");

  lines.push(`WEARABLE: ${connected ? "Oura Ring verbunden" : env && ouraConfigured(env) ? "keins verbunden (Oura kann per send_connect_button verbunden werden)" : "keins verbunden (Oura ist auf diesem Bot noch nicht freigeschaltet)"}`);
  if (wearable.length) {
    lines.push("(Tag | Schlaf h | Schlaf-Score | Erholung | HRV | Ruhepuls | Schritte | Stress)");
    for (const w of wearable) {
      const v = (x) => (x === null || x === undefined ? "?" : typeof x === "number" ? r1(x) : x);
      lines.push(`- ${w.day} | ${v(w.sleep_hours)} | ${v(w.sleep_score)} | ${v(w.readiness)} | ${v(w.hrv)} | ${v(w.resting_hr)} | ${v(w.steps)} | ${w.stress ? STRESS_DE[w.stress] ?? w.stress : "?"}`);
    }
  }
  lines.push("");

  lines.push("TRAININGSPLAN:");
  lines.push(planTraining || "- noch keiner gespeichert");
  lines.push("");
  lines.push("ERNÄHRUNGSPLAN:");
  lines.push(planNutrition || "- noch keiner gespeichert");
  lines.push("");

  lines.push("NOTIZEN ÜBER DEN NUTZER:");
  if (notes.length === 0) lines.push("- noch keine");
  for (const n of notes) lines.push(`- ${n}`);
  lines.push("");

  lines.push("GESPEICHERTE REZEPTE (id | Titel | kcal | Protein g):");
  if (recipes.length === 0) lines.push("- noch keine");
  for (const r of recipes) lines.push(`- ${r.id} | ${r.title} | ${r.kcal ? r0(r.kcal) : "?"} | ${r.protein_g ? r0(r.protein_g) : "?"}`);

  return lines.join("\n");
}

// Bringt den Verlauf in die Form, die die Claude-API verlangt:
// beginnt mit "user", gleiche Rollen hintereinander werden zusammengelegt.
export function normalizeMessages(list) {
  const out = [];
  for (const m of list) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    if (!blocks || blocks.length === 0) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content.push(...blocks);
    else out.push({ role: m.role, content: [...blocks] });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

// Ein Gesprächsschritt: Nachricht (oder Check-in) rein, Antwort des Coachs raus.
//   content: Text oder Inhaltsblöcke (Bild + Text) für Claude
//   logText: was im Verlauf gespeichert wird (Bilder werden nicht gespeichert)
//   kind:    'chat' für echte Nachrichten des Nutzers, 'event' für Check-ins
//   photoFileId: Telegram-Kennung des Fotos dieser Nachricht (für Fortschrittsfotos)
// Rückgabe: { reply, buttons, attachments }
//   buttons:     Antworten zum Antippen oder null
//   attachments: zusätzliche Nachrichten (z. B. ein frisch gespeicherter Plan)
//   link:        { text, label, url } für einen Button, der eine Adresse öffnet (z. B. Oura verbinden)
export async function runCoach(env, { content, logText, kind = "chat", date = new Date(), photoFileId = null }) {
  const db = env.DB;
  const now = berlinNow(date);

  // Verlauf und aktueller Stand kommen in einem einzigen Datenbank-Aufruf.
  const loadState = async () => {
    await refreshAutoHabits(db, now.day, await getProfile(db));
    return withReadBatch(db, async (d) => ({ history: await loadHistory(d, 16), context: await buildContext(d, now, env) }));
  };
  let loaded = await loadState();
  const history = loaded.history;
  await saveMessage(db, "user", kind, logText);

  const messages = normalizeMessages([...history, { role: "user", content }]);
  const replies = [];
  const state = { buttons: null, attachments: [], env, photoFileId, link: null };

  for (let round = 0; round < 5; round++) {
    // Nach einer Runde mit Werkzeugen wird der Stand neu geladen, damit frisch Eingetragenes sichtbar ist.
    if (round > 0) loaded = await loadState();
    const system = `${SYSTEM_PROMPT}\n\n${loaded.context}`;
    const response = await callClaude(env, { system, messages, tools: TOOLS });
    const blocks = Array.isArray(response.content) ? response.content : [];

    const text = blocks
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    const toolUses = blocks.filter((b) => b.type === "tool_use");

    if (text) replies.push(text);
    if (toolUses.length === 0) break;

    const results = [];
    let failed = false;
    for (const use of toolUses) {
      let result;
      try {
        result = await executeTool(db, use.name, use.input || {}, now, state);
      } catch (err) {
        result = { ok: false, error: String(err?.message || err) };
      }
      // Liefert ein Werkzeug ein Bild (früheres Fortschrittsfoto), geht es als Bild an Claude.
      const { __image, ...plain } = result;
      const json = JSON.stringify(plain);
      results.push({
        type: "tool_result",
        tool_use_id: use.id,
        content: __image ? [{ type: "text", text: json }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: __image } }] : json,
      });
      failed = failed || result.ok === false;
    }

    const needsFollowUp = !text || toolUses.some((u) => READ_TOOLS.has(u.name)) || failed;
    if (!needsFollowUp) break;

    messages.push({ role: "assistant", content: blocks });
    messages.push({ role: "user", content: results });
  }

  const reply = replies.join("\n\n").trim() || "Ist eingetragen.";
  await saveMessage(db, "assistant", kind, reply);
  return { reply, buttons: state.buttons, attachments: state.attachments, link: state.link };
}

// Kurzer Überblick ohne KI-Aufruf (Befehl /status).
export async function statusText(db, date = new Date()) {
  const now = berlinNow(date);
  const profile = await getProfile(db);
  const totals = await todayTotals(db, now.day);
  const latest = await db.prepare("SELECT day, kg FROM weights ORDER BY day DESC LIMIT 1").first();
  const monday = mondayOf(now.day, now.weekday);
  const trained = await db
    .prepare("SELECT COUNT(DISTINCT day) AS n FROM workouts WHERE day >= ? AND day <= ?")
    .bind(monday, now.day)
    .first();

  const lines = [`Heute, ${now.weekdayName} ${formatDayDE(now.day)}`];
  if (profile.kcal_target) {
    const pct = Math.round((totals.kcal / profile.kcal_target) * 100);
    lines.push(`Kalorien: ${r0(totals.kcal)} von ${r0(profile.kcal_target)} (${pct} %)`);
    lines.push(`Protein: ${r0(totals.protein)} von ${r0(profile.protein_target_g)} g`);
  } else {
    lines.push(`Kalorien: ${r0(totals.kcal)} (noch kein Tagesziel)`);
    lines.push(`Protein: ${r0(totals.protein)} g`);
  }
  lines.push(`Einträge: ${totals.n}`);
  lines.push("");

  if (latest) {
    lines.push(`Gewicht: ${r1(latest.kg)} kg (${formatDayDE(latest.day)})`);
    if (profile.start_weight_kg) {
      const gain = latest.kg - profile.start_weight_kg;
      const change = goalChange(profile);
      if (change === null) lines.push(`Start ${r1(profile.start_weight_kg)} kg, seitdem ${signed(gain)} kg`);
      else if (change === 0) lines.push(`Start ${r1(profile.start_weight_kg)} kg, Ziel: halten. Seitdem ${signed(gain)} kg`);
      else {
        lines.push(`Start ${r1(profile.start_weight_kg)} kg, Ziel ${r1(profile.start_weight_kg + change)} kg`);
        lines.push(`Fortschritt: ${signed(gain)} von ${signed(change)} kg`);
      }
    }
  } else {
    lines.push("Gewicht: noch nichts eingetragen");
  }
  lines.push("");
  lines.push(`Training diese Woche: ${trained?.n ?? 0} von ${profile.training_days.length || 3}`);
  return lines.join("\n");
}

export async function planText(db) {
  const training = await getJSON(db, "plan_training", null);
  const nutrition = await getJSON(db, "plan_nutrition", null);
  return [
    "TRAININGSPLAN",
    training || "Noch keiner gespeichert. Schreib mir einfach, dann erstellen wir ihn.",
    "",
    "ERNÄHRUNGSPLAN",
    nutrition || "Noch keiner gespeichert. Schreib mir einfach, dann erstellen wir ihn.",
  ].join("\n");
}
