import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'how-date-polls-work',
    title: 'Come funziona un sondaggio sulle date',
    summary: 'Proponi qualche opzione, condividi un solo link e lascia emergere l’orario migliore.',
    group: 'Le basi',
    body: `Trovare via email una data che vada bene a un gruppo finisce spesso in una lunga catena di «Martedì posso, ma non di mattina». Un sondaggio sulle date sostituisce quella catena con un’unica pagina che tutti possono compilare.

## L’idea

1. Chi organizza propone alcune date o alcuni orari possibili.
2. Condivide un solo link con tutte le persone coinvolte.
3. Ognuno apre il link, scrive il proprio nome e per ogni opzione indica **libero**, **se necessario** o **non libero**.
4. I risultati sommano le risposte di ogni opzione, così gli orari che vanno bene a più persone risaltano.
5. Chi organizza conferma l’orario scelto, e chiunque apra il link lo vede.

Nessuno ha bisogno di un account per rispondere. Nemmeno chi organizza: senza accedere riceve un link di amministrazione privato per gestire il sondaggio, e può aggiungere un indirizzo email se vuole gli avvisi.

## Due tipi di sondaggio

- I sondaggi **a orari** sono per riunioni e chiamate: ogni opzione ha un orario di inizio e una durata.
- I sondaggi **a giornate** sono per viaggi, eventi e tutto ciò per cui conta solo la data.

## Consigli per un buon sondaggio

- Offri abbastanza opzioni da lasciare una vera scelta, ma non così tante da rendere noioso rispondere. Da quattro a otto di solito funziona bene.
- Usa «se necessario» con sincerità. Dice a chi organizza che un orario è possibile ma non ideale, e lo aiuta a decidere in caso di parità.
- Dai al sondaggio un titolo chiaro. È la prima cosa che si vede aprendo il link.
- Se coinvolgi persone in paesi diversi, controlla il fuso orario prima di condividere (vedi «I fusi orari spiegati»).
- Quando confermi un orario, il modulo di risposta si chiude, così nessuno resta a chiedersi se deve continuare a votare.`,
  },
  {
    id: 'time-zones-explained',
    title: 'I fusi orari spiegati',
    summary: 'Perché le 15:00 non sono lo stesso momento ovunque, e come l’app tiene tutti allineati.',
    group: 'Le basi',
    body: `Un orario da solo, come «martedì alle 15:00», ha senso solo se sai dove sono le 15:00. I fusi orari sono il modo in cui il mondo si accorda su questo.

## Scostamenti e nomi

Ogni fuso orario è avanti o indietro di un certo numero di ore rispetto a un orario di riferimento comune chiamato UTC (tempo coordinato universale). Londra d’inverno è a UTC+0, Roma a UTC+1 e New York a UTC−5. Quindi le 15:00 a Londra sono le 16:00 a Roma e le 10:00 a New York.

Lo scostamento da solo non basta, perché molti luoghi spostano le lancette per l’ora legale, e non tutti nello stesso giorno. Per questo i computer usano fusi con un nome, come Europe/Rome o America/New_York. Un fuso con nome contiene tutta la storia dei cambi d’ora di quel luogo, quindi dà lo scostamento giusto per qualsiasi data.

## Come se ne occupa questa app

- Ogni sondaggio ha un solo fuso orario. All’inizio è quello di chi organizza, che può sceglierne un altro.
- Le opzioni sono scritte nell’ora locale di quel fuso. «10:00 del 3 marzo, Europe/Rome» indica sempre lo stesso momento, anche se nel frattempo inizia l’ora legale.
- La pagina del sondaggio indica in che fuso si trova. Se il tuo dispositivo è in un altro fuso, un pulsante ti permette di vedere tutti gli orari nel tuo; puoi anche scegliere qualsiasi altro fuso o tornare a quello del sondaggio.
- Cambiare il fuso in cui visualizzi gli orari cambia solo come vengono mostrati. I momenti restano gli stessi, quindi tutti rispondono sugli stessi istanti.
- Le opzioni a giornata intera sono solo date, quindi non vengono convertite.
- Quando aggiungi un orario al tuo calendario, l’evento viene fissato nel momento esatto concordato, così il calendario lo mostra nella tua ora locale.

## Una trappola comune

Se crei un sondaggio mentre sei in viaggio, il tuo dispositivo potrebbe essere impostato sul fuso del luogo in cui ti trovi. Controlla il fuso del sondaggio prima di condividerlo, così «le 9:00» saranno le 9:00 nel luogo in cui si tiene davvero la riunione.`,
  },
  {
    id: 'hosting-a-poll',
    title: 'Organizzare un sondaggio, dalla bozza all’orario confermato',
    summary: 'Creare, modificare, confermare e ritrovare i tuoi sondaggi.',
    group: 'Come funziona',
    body: `## Creare un sondaggio

1. Dai un titolo al sondaggio e scegli tra orari e giornate intere.
2. Aggiungi le opzioni. Se hai collegato un calendario, gli orari in cui sei già occupato sono ombreggiati, e **Suggerisci orari** può riempire il sondaggio con quattro opzioni prese dal tuo tempo libero: solo nei giorni feriali, tra le 10:00 e le 16:00 nel fuso del sondaggio, e al massimo una al mattino e una al pomeriggio nello stesso giorno.
3. Accedi con il tuo Universal ID, oppure prosegui senza. Senza, ricevi un link di amministrazione privato per gestire il sondaggio (vedi sotto) e l’indirizzo email è facoltativo: aggiungilo e confermalo con un codice monouso se vuoi gli avvisi di risposta, una pagina di prenotazione o ritrovare i tuoi sondaggi da un altro dispositivo.
4. Condividi il link.

## Cambiare idea

Subito dopo aver creato un sondaggio puoi tornare a modificare gli orari, finché nessuno ha risposto. Mentre modifichi, chi apre il link viene invitato a riprovare tra poco, e le risposte vengono rifiutate finché non salvi. Se lasci una modifica aperta per dieci minuti senza salvare, scade da sola e il sondaggio si riapre.

## Confermare un orario

Quando le risposte sono arrivate, scegli l’opzione vincente con **Conferma questo orario**. Solo chi organizza può farlo. Chiunque apra il link vede allora un banner «Confermato» con l’orario scelto. Puoi cambiare o annullare la scelta in seguito.

Dal banner puoi:

- Inviare via email l’orario confermato, con un invito di calendario allegato, a tutti coloro che hanno lasciato un indirizzo. Succede solo quando fai clic, mai in automatico.
- Usare **Copia email** per inviare il messaggio dalla tua casella di posta, con destinatari, oggetto e testo pronti da copiare.
- Aggiungere l’orario al tuo calendario.

## Aggiungere a un calendario

Ogni risultato, e anche il banner di conferma, ha un pulsante **Aggiungi al calendario** con Google Calendar, Outlook o un file di calendario per app come Calendario di Apple. L’evento viene preparato sul tuo dispositivo.

## Il tuo link di amministrazione privato

Se crei un sondaggio senza accedere con il tuo Universal ID, ricevi anche un link di amministrazione privato. Tienilo per te e conservalo in un posto sicuro.

- **Se non hai indicato un indirizzo email**, chiunque apra il link può gestire il sondaggio: confermare un orario, modificarlo o eliminarlo. È l’unico modo per gestire il sondaggio da un altro dispositivo. Aprirlo su un altro dispositivo vi sposta il sondaggio, quindi il dispositivo usato prima smette di elencarlo finché non riapri il link lì.
- **Se hai confermato un indirizzo email**, il sondaggio appartiene a quell’indirizzo, non al link. Il link funziona solo su un dispositivo in cui hai confermato lo stesso indirizzo.

Questo dispositivo ricorda il link e, finché gestisce il sondaggio, dalla pagina del sondaggio puoi copiarlo di nuovo. I nostri server ne conservano solo un’impronta a senso unico (un hash), mai il link stesso. Un link che apri o conservi dopo l’accesso con il tuo Universal ID viene usato qui solo mentre quell’account è connesso.

## Ritrovare i tuoi sondaggi

Sul dispositivo in cui li hai creati, su un dispositivo in cui hai aperto il link di amministrazione di un sondaggio, o ogni volta che hai effettuato l’accesso come organizzatore, la pagina di creazione elenca i tuoi sondaggi attivi, con quante persone hanno risposto, l’orario confermato se c’è e quando scade ogni link. Puoi copiare un link, eliminare un sondaggio o eliminare in un colpo solo tutti i sondaggi scaduti.`,
  },
  {
    id: 'poll-options',
    title: 'Pagine di prenotazione, scadenza, avvisi e calendari',
    summary: 'A cosa serve ciascuna delle opzioni di «Opzioni di questo sondaggio».',
    group: 'Come funziona',
    body: `Le opzioni del sondaggio che stai creando si trovano nel menu del tuo profilo, sotto **Regola questa app** → **Opzioni di questo sondaggio**. Valgono solo per quel sondaggio.

## Pagina di prenotazione («Solo noi due»)

Per un incontro a due. Invece di raccogliere le disponibilità di tutti, la persona a cui mandi il link sceglie uno dei tuoi orari, inserisce nome e indirizzo email, e l’appuntamento viene prenotato subito. Non devi confermare nulla, e ricevete entrambi un invito di calendario via email. Se hai collegato un calendario che lo consente, l’invito può partire dal tuo calendario. Puoi annullare una prenotazione in seguito, e l’altra persona viene avvisata. Una pagina di prenotazione richiede il tuo indirizzo email, perché è lì che vengono inviate le prenotazioni.

## Validità del link

Il link di un sondaggio funziona per 7, 30, 90 o 180 giorni. Di proposito non c’è l’opzione «non scade mai», perché questi link vengono condivisi liberamente. Quando il link scade, il sondaggio diventa di sola lettura: si può ancora vedere, ma non si accettano nuove risposte. 30 giorni dopo la scadenza del link, il sondaggio e le sue risposte vengono eliminati.

## Avvisi di risposta

Spunta questa opzione per ricevere un’email ogni volta che una nuova persona risponde. Chi modifica una risposta già data non fa partire un’altra email. Gli avvisi non sono disponibili per una pagina di prenotazione, perché ogni prenotazione ti manda comunque un’email. Gli avvisi richiedono il tuo indirizzo email.

## Il tuo calendario

Puoi collegare un calendario Google o Microsoft. L’app lo usa per ombreggiare gli orari in cui sei già occupato mentre prepari un sondaggio, e per suggerire orari liberi. A seconda del fornitore e dell’autorizzazione concessa, può anche mostrare i titoli degli eventi e aggiungere un orario confermato al tuo calendario. Puoi scollegarlo in qualsiasi momento, e così la connessione salvata viene eliminata.

## Fuso orario

Ogni sondaggio ha un solo fuso orario. All’inizio è il tuo, e puoi sceglierne un altro. Vedi «I fusi orari spiegati».

## E inoltre

Puoi aggiungere un luogo, come un link per la videochiamata o una sala, e scegliere un colore per la pagina del sondaggio. Se hai effettuato l’accesso con un’organizzazione, il suo logo può comparire sulla pagina, oppure puoi aggiungere il tuo.`,
  },
  {
    id: 'who-can-see-what',
    title: 'Chi può vedere il tuo sondaggio e le tue risposte',
    summary: 'Cosa vede chiunque abbia il link, cosa vede solo chi organizza e cosa resta privato.',
    group: 'Privacy e sicurezza',
    body: `Un sondaggio sulle date è fatto per essere condiviso tramite link, quindi è utile sapere esattamente cosa mostra quel link.

## Chiunque abbia il link può vedere

- Il titolo, le opzioni, il fuso orario e il luogo del sondaggio, oltre all’eventuale colore o logo.
- Il nome di ogni partecipante, e se per ciascuna opzione ha indicato libero, se necessario o non libero.
- L’orario confermato, una volta scelto da chi organizza.

I link dei sondaggi sono composti da dieci caratteri casuali, il che li rende molto difficili da indovinare. Ma chiunque riceva il link inoltrato da te può vedere tutto quanto sopra, quindi pensa a chi lo mandi.

## Solo chi organizza può vedere

- Gli indirizzi email che i partecipanti hanno scelto di lasciare. Servono per inviare l’orario confermato e per compilare gli inviti di calendario, e non vengono mai mostrati agli altri partecipanti.
- Il link di amministrazione privato del sondaggio, finché chi organizza lo tiene per sé. A meno che chi organizza non abbia confermato un indirizzo email, chiunque lo abbia può gestire il sondaggio.

## Nessun altro vede

- L’indirizzo email di chi organizza, se l’ha indicato. Viene conservato per inviargli gli avvisi e le email di prenotazione, e non compare sulla pagina del sondaggio.

## Solo tu puoi modificare la tua risposta

La prima volta che salvi una risposta, il sondaggio dà a questo dispositivo una chiave privata per quella risposta. Solo un dispositivo che ha quella chiave può modificare o eliminare le tue risposte, quindi chi scrive lo stesso nome non può sovrascriverle. Sotto la risposta salvata, **Il tuo link di modifica** contiene la chiave: aprilo su un altro dispositivo per modificare lì le tue risposte, e tienilo per te, perché chiunque lo abbia può modificarle o eliminarle. **Rimuovi le mie risposte** toglie le tue risposte dal sondaggio. Se perdi il link, chiedi a chi organizza: può eliminare la tua risposta così potrai rispondere di nuovo.

Ogni nome si può usare una sola volta per sondaggio: se qualcuno ha già risposto con il tuo, aggiungi un’iniziale o il cognome. Le risposte salvate prima che esistessero i link di modifica si possono ancora aggiornare scrivendo esattamente lo stesso nome, finché il salvataggio successivo non le lega a quel dispositivo.

Per risparmiarti di riscriverli, questo dispositivo ricorda il nome e l’indirizzo email usati l’ultima volta che hai risposto, e le chiavi delle risposte date qui. Quello che dai dopo l’accesso con il tuo Universal ID, e le chiavi di quelle risposte, vengono usati solo mentre quell’account è connesso. Tutto resta su questo dispositivo.

## Lasciare un’email è facoltativo

Puoi rispondere senza indicare un indirizzo email. Se ne lasci uno, chi organizza potrà inviarti l’orario confermato. Lascia il campo vuoto se non vuoi; rispondere di nuovo con il campo vuoto rimuove l’indirizzo dato in precedenza.`,
  },
  {
    id: 'what-is-stored',
    title: 'Cosa viene conservato, e per quanto tempo',
    summary: 'Dove stanno i dati dei sondaggi, cosa fa la scadenza e cosa viene inviato a chi.',
    group: 'Privacy e sicurezza',
    body: `## Sui nostri server

Un sondaggio deve stare in un posto raggiungibile da tutti, quindi sondaggi e risposte sono conservati sui nostri server. Questo comprende:

- Il sondaggio stesso: titolo, opzioni, fuso orario, impostazioni, la lingua usata da chi organizza e, se indicato, il suo indirizzo email.
- Ogni risposta: il nome indicato, le scelte fatte, quando è stata salvata e un’impronta a senso unico (un hash) del suo link di modifica. Il link in sé non viene conservato.
- Gli indirizzi email che i partecipanti hanno scelto di lasciare, e il nome e l’indirizzo email di chi prenota su una pagina di prenotazione, ciascuno con la lingua che quella persona stava usando.
- Un logo caricato da chi organizza. La pagina del sondaggio deve mostrarlo, quindi il sondaggio contiene un link di lunga durata al logo, che chiunque abbia il link del sondaggio può caricare.
- Se chi organizza ha collegato un calendario, le chiavi di accesso di quella connessione. Restano solo sul server, non vengono mai inviate all’app e servono solo a fare ciò che chi organizza ha chiesto. Scollegando il calendario vengono eliminate.
- Per un sondaggio con link di amministrazione privato, un’impronta a senso unico (un hash) del link, usata per verificarlo quando viene aperto. Il link stesso non viene conservato.
- Per chi organizza senza indicare un indirizzo email, un identificativo ospite anonimo, senza nome né email, a cui appartiene il sondaggio.

Tutto viaggia su connessioni crittografate ed è protetto da regole di accesso. Non è crittografato end-to-end, quindi i nostri sistemi possono tecnicamente leggerlo.

## Per quanto tempo

Quando il link di un sondaggio scade, il sondaggio smette di accettare risposte e diventa di sola lettura. Non viene eliminato in quel momento, così chi organizza può ancora rileggere le risposte. 30 giorni dopo la scadenza del link, il sondaggio viene eliminato automaticamente, insieme a tutto ciò che è elencato qui sotto. Chi organizza può eliminarlo prima, e l’elenco dei sondaggi permette di eliminare in un solo passaggio tutti quelli scaduti.

Eliminando un sondaggio si eliminano anche le sue risposte, gli indirizzi email dei partecipanti e i dati di calendario collegati. Annullando una prenotazione si elimina l’indirizzo email dell’altra persona, dopo che l’app ha provato ad avvisarla.

## Email

L’app invia email solo in questi casi:

- Un codice monouso, quando chi organizza conferma il proprio indirizzo email.
- Un avviso di risposta a chi organizza, se ha attivato gli avvisi.
- L’orario confermato ai partecipanti che hanno lasciato un indirizzo, solo quando chi organizza fa clic per inviarlo.
- Le conferme e gli annullamenti delle prenotazioni, su una pagina di prenotazione.

Ogni email è scritta nella lingua di chi la riceve: quella che usava quando ha lasciato il suo indirizzo, o quella in cui chi organizza ha creato il sondaggio. Le email vengono inviate per nostro conto tramite un servizio di invio email.

## Sul tuo dispositivo

Questo dispositivo ricorda il nome e l’indirizzo email della tua ultima risposta, i link di modifica delle risposte date qui, le impostazioni di visualizzazione e, se organizzi, il tuo accesso e i link di amministrazione privati dei sondaggi creati o aperti qui. Gli eventi che aggiungi con **Aggiungi al calendario** vengono preparati sul tuo dispositivo. Scegliendo Google o Outlook si apre quel servizio con i dettagli dell’evento già compilati.

## Il tuo Universal ID

Chi organizza può accedere con un Universal ID, l’unico account condiviso tra le app UNI·SIM, confermare un indirizzo email con un codice monouso oppure semplicemente conservare il link di amministrazione privato del sondaggio. Rispondere a un sondaggio non richiede mai un account.

## Contare le aperture

Sul sito web, la prima volta che apri l’app ogni giorno, aggiunge uno al conteggio anonimo delle aperture del giorno, inviato dopo il tuo primo clic o tasto premuto. Quel conteggio contiene solo il nome dell’app e il tipo di piattaforma («web» sul sito): nessun identificativo, nessun account e niente su ciò che fai. Un segno «già contato oggi» resta sul tuo dispositivo e non viene mai inviato. Le app per iPhone, Android e desktop non lo inviano. In tutte le versioni, se hai effettuato l’accesso con un Universal ID collegato a un’azienda, l’app registra una volta per visita che è stata aperta, mai cosa ci hai fatto.`,
  },
]

export default articles
