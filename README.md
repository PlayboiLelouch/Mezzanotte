# MEZZANOTTE 4.1 — The Discipline Experience

PWA gratuita per iPhone per costruire disciplina con due abitudini:
**a letto entro mezzanotte** e **almeno 5 minuti di lettura** al giorno, in un percorso di 30 giorni.

App: https://playboilelouch.github.io/Mezzanotte/

**Sfida ufficiale: lunedì 30 novembre 2026 (Giorno 1) – martedì 29 dicembre 2026 (Giorno 30).**
Fase 1: 30 nov – 6 dic · Fase 2: 7–13 dic · Fase 3: 14–20 dic · Fase 4: 21–27 dic · Finale: 28–29 dic (2 notti e 2 letture).
Totale obiettivi: 22 notti in orario, 23 giorni di lettura, almeno 115 minuti.
Prima del 30 novembre l'app mostra una schermata di preparazione con conto alla rovescia: nulla viene conteggiato.

Nessun backend, account, database esterno, analytics, pubblicità o servizio a pagamento.
Tutti i dati restano sul dispositivo. Costo operativo: 0 €.

## Principi

- Uso quotidiano in meno di 30 secondi: 1 tocco per la lettura («Ho letto 5 minuti»), 2 tocchi per il sonno
  («A letto ora» + conferma). Il sonno non si completa mai con un tocco anticipato.
- Gratificazione basata solo sul comportamento reale: XP, livelli e traguardi sono calcolati dalle registrazioni
  (modificarle più volte non duplica nulla). Nessun premio per il tempo passato nell'app.
- Nessuna dinamica punitiva: saltare un giorno non toglie XP, livello o progressi. Serie e costanza sono separate.
- Gli obiettivi cambiano solo con il consenso dell'utente.

## Funzioni

| Sezione | Contenuto |
| --- | --- |
| **Oggi** | Intestazione compatta (data, giorno, emblema del livello, XP mancanti), un solo suggerimento, routine serale a un passo (dalle 23:15), missioni Sonno e Lettura con azioni esplicite, settimana compatta, prossimo traguardo |
| **Obiettivi** | Percorso con giorni trascorsi e obiettivi raggiunti separati, totali 22/23/115, fase corrente aperta, altre fasi espandibili, prossimo traguardo, proposte |
| **Progressi** | Notti rispettate, giorni di lettura, minuti, costanza; settimana in corso e settimane passate; grafici con unità e legenda; calendario con simboli; storico |
| **Profilo** | Emblema del livello, XP totali e nel livello, 14 medaglie premium con requisito, progresso e data di sblocco, abitudini, promemoria iOS, preferenze, backup, versione |

- **Sonno**: «A letto ora» apre una conferma e registra l'orario reale solo dopo «Sì, registra». 00:00 è in orario,
  00:01 in ritardo; fino alle 4:59 la notte appartiene alla sera precedente. Notti passate: entro/dopo, orario e ore
  facoltativi; un orario non ancora arrivato viene rifiutato. Sabato sera libero (anche se registrato domenica
  prima delle 5:00). Obiettivi: 4 → 5 → 5 → 6 notti su 6, poi 2 su 2.
- **Lettura**: «Ho letto 5 minuti», minuti manuali, timer al secondo (5 minuti = almeno 300 s; sessioni sommate;
  tempo dai timestamp, resiste a blocco schermo e ricarica; scelta del giorno se la lettura attraversa le 5:00).
  Obiettivi: 4 → 5 → 6 → 6 giorni su 7, poi 2 su 2. Il minimo giornaliero non sale mai da solo: un aumento viene proposto
  solo quando l'abitudine è consolidata.
- **XP**: +20 per abitudine, +10 per giornata completa, +50 per ogni obiettivo settimanale raggiunto.
  Livelli: Inizio (0), Costruttore (150), Costante (450), Disciplinato (900), Determinato (1500), Inarrestabile (2300), poi oltre.
- **Anti-abbandono**: bentornato positivo con recupero dei giorni, costanza su obiettivi realistici,
  proposta di settimana più leggera dopo due settimane sotto obiettivo (mai applicata senza consenso).
- **Promemoria**: le web app su iPhone non possono programmare notifiche locali senza un server, quindi l'app
  guida a configurare Salute (Rilassamento alle 23:15), Sveglie e Promemoria di iOS.

## Struttura

```
site/                 l'app pubblicata
  js/core.js          date e orari (giorno logico: fino alle 5:00 conta il giorno prima)
  js/store.js         schema dei dati, migrazioni, import/export (puro)
  js/engine.js        stati, percorso, costanza, XP, livelli, traguardi, proposte (puro)
  js/messages.js      messaggi contestuali da regole locali (puro)
  js/evening.js       sonno esplicito, routine serale, timer (puro)
  js/views.js         modelli HTML delle schermate
  js/medals.js        medaglie premium ed emblema del livello (SVG)
  js/app.js           persistenza, azioni, celebrazioni, timer, aggiornamenti
  js/fx.js, icons.js  feedback (aptica dove supportata, suoni opzionali) e icone
  sw.js               service worker: offline e aggiornamento automatico
tests/                unit test (node --test, più fusi orari) ed end-to-end (Playwright)
tests/fixtures/v1-site  copia dell'app 1.0 per testare l'aggiornamento reale
tools/                icone, splash screen, screenshot
```

## Novità 4.1 — flessibilità e disciplina

- **Sabato facoltativo, ma premiato**: resta libero e fuori dalle notti richieste. Se vai comunque a letto entro
  le 00:00: +20 XP, statistiche e traguardi aggiornati, serie più lunga, giornata completa con la lettura e il
  messaggio «Hai rispettato il tuo obiettivo anche nel giorno libero». Tardi o nulla registrato: nessun fallimento.
  Il sabato riuscito non conta per l'obiettivo settimanale: compare come «+1» bonus.
- **Eccezione programmata** (Sonno → Dettagli): una a settimana, in anticipo (mai per notti passate o già
  registrate, mai di sabato), motivazione facoltativa, annullabile. Nessun XP per il sonno quella notte, nessuna
  perdita di XP, serie intatta, lettura invariata. La notte esce da quelle richieste: il target resta quello
  originale finché è raggiungibile, altrimenti si adatta alle notti disponibili con il motivo scritto.
  Andando comunque a letto entro le 00:00 l'eccezione si annulla da sola e la notte vale come sempre.
- Colori: viola per il sonno completato, oro champagne (rombo) per le eccezioni, grigio neutro per i giorni liberi.
- Dati: nessuna migrazione distruttiva (campi `exc` e `note` facoltativi nelle notti); copia dei dati 4.0 in
  `mezzanotte:backup-pre-4.1`. Punto di ripristino: branch `ripristino-v4.0.0`.

## Novità 4.0

- Registrazione del sonno solo con conferma esplicita (rimosso l'orario automatico dopo le 21:00).
- Routine serale: un solo passaggio per volta (23:15 / 23:30 / 23:45 / dopo mezzanotte), dettagli espandibili, nessun XP.
- Timer immersivo come la tavola 05; corretto l'arrotondamento: si salvano i secondi effettivi.
- Home più corta: riepilogo delle settimane spostato in Progressi, in Oggi solo un richiamo di una riga.
- Celebrazioni raggruppate in un'unica schermata (livello, fase, bilancio) o un'unica notifica; la sera nessuna
  schermata a tutto schermo; giornata completa: «Hai mantenuto la parola data a te stesso».
- Medaglie in metallo satinato e smalto (stessi 14 identificatori), emblema del livello con scudo e alloro.
- Accessibilità: aree di tocco ≥ 44 px, focus gestito nelle finestre (Esc chiude, focus restituito),
  stati sempre con testo o simbolo, testo in rem che segue la dimensione del testo di iOS.

## Dati e migrazione

- Schema 4 in `localStorage["mezzanotte:v2"]` (nome della chiave invariato) con copia in IndexedDB.
- Migrazione 3 → 4: i minuti di lettura diventano secondi esatti (`min × 60`, nessun arrotondamento); copia
  intatta dei dati 3.1 in `mezzanotte:backup-pre-4.0`; idempotente; date di sblocco salvate in `meta.unlocked`
  (per le medaglie precedenti la data è ricostruita dalle registrazioni, mai inventata).
- Migrazione 2 → 3 (avvio ufficiale): registrazioni precedenti al 30/11/2026, percorsi di prova e abitudini di prova
  vanno in `trial`; i dati 3.0 originali restano in `mezzanotte:backup-pre-3.1`.
- Alla prima apertura della 3.0 i dati 1.x (`mezzanotte:v1`) vengono migrati senza perdite; l'originale
  viene conservato in `mezzanotte:backup-pre-3.0`. La migrazione è versionata, idempotente e testata.
- A ogni salvataggio viene aggiornata anche una copia compatibile 1.x in `mezzanotte:v1`: tornando alla
  versione precedente non si perdono i progressi (e se la 1.x scrive nuovi dati, la 3.0 li recupera).
- Importazione compatibile con i backup 1.x e 3.x. Prima di un'importazione o di una cancellazione, i dati
  attuali vengono copiati in `mezzanotte:backup-prima-del-reset`.
- Nuove abitudini (sì/no o minuti, giorni a settimana, icona, colore) si aggiungono senza modificare il motore;
  nell'app si sbloccano al termine del primo percorso.

## Comandi

```bash
npm test                  # test della logica in 4 fusi orari
npm run test:e2e          # end-to-end in Chromium con emulazione iPhone (richiede playwright)
npm run serve             # anteprima locale su http://localhost:8080
npm run screenshots       # 24 scenari (giorno 1, giorno 10, routine, sonno, timer, celebrazioni, bilancio) su 3 iPhone emulati
npm run icons             # rigenera icone e splash
```

Per una nuova versione aggiorna `VERSION` in `site/sw.js` e in `site/js/app.js`: il service worker si
installa e si attiva da solo, e l'app aperta si ricarica sulla nuova versione senza toccare i dati.

## Pubblicazione e ripristino

Il workflow `.github/workflows/pages.yml` esegue tutti i test (unitari ed end-to-end) e pubblica `site/`
su GitHub Pages a ogni push su `main`. Punti di ripristino: i branch `ripristino-v1.0.0`, `ripristino-v3.0.0`, `ripristino-v3.1.0` e `ripristino-v4.0.0` contengono le versioni pubblicate
prima dei rispettivi aggiornamenti.

## Limitazioni

- I test automatici usano Chromium con emulazione iPhone, non Safari su un iPhone reale.
- Il feedback aptico su iPhone usa l'unico meccanismo disponibile alle web app (interruttore nativo, iOS 18+).
- Niente notifiche programmate: vedi Promemoria.
