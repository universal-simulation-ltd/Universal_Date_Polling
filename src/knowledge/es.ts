import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'how-date-polls-work',
    title: 'Cómo funciona una encuesta de fechas',
    summary: 'Propón algunas opciones, comparte un solo enlace y deja que la mejor salga a la luz.',
    group: 'Lo básico',
    body: `Encontrar por correo una fecha que le venga bien a un grupo suele acabar en una larga cadena de «El martes puedo, pero no por la mañana». Una encuesta de fechas sustituye esa cadena por una sola página que todos pueden rellenar.

## La idea

1. El organizador propone varias fechas u horas posibles.
2. Comparte un único enlace con todas las personas que deben asistir.
3. Cada persona abre el enlace, escribe su nombre y marca cada opción como **disponible**, **si es necesario** o **no disponible**.
4. Los resultados suman las respuestas de cada opción, de modo que destacan las que mejor encajan con más personas.
5. El organizador confirma la opción ganadora y todo el que abra el enlace la ve.

Nadie necesita una cuenta para responder. El organizador tampoco: sin iniciar sesión, recibe un enlace de administración privado para gestionar la encuesta, y puede añadir un correo electrónico si quiere avisos.

## Dos tipos de encuesta

- Las encuestas **por horas** son para reuniones y llamadas: cada opción tiene una hora de inicio y una duración.
- Las encuestas **por días completos** son para viajes, eventos y todo aquello en lo que solo importa la fecha.

## Consejos para una buena encuesta

- Ofrece suficientes opciones para que haya una elección real, pero no tantas que responder se haga pesado. Entre cuatro y ocho suele funcionar bien.
- Usa «si es necesario» con sinceridad. Le indica al organizador que una hora es posible pero no ideal, lo que le ayuda a desempatar.
- Pon a la encuesta un título claro. Es lo primero que se ve al abrir el enlace.
- Si preguntas a personas de distintos países, revisa la zona horaria antes de compartir (consulta «Las zonas horarias, explicadas»).
- Cuando confirmes una hora, el formulario de respuesta se pliega, para que nadie se quede dudando de si seguir votando.`,
  },
  {
    id: 'time-zones-explained',
    title: 'Las zonas horarias, explicadas',
    summary: 'Por qué las 15:00 no son el mismo momento en todas partes, y cómo lo gestiona la aplicación.',
    group: 'Lo básico',
    body: `Una hora por sí sola, como «el martes a las 15:00», solo tiene sentido si se sabe dónde son las 15:00. Las zonas horarias son la forma en que el mundo se pone de acuerdo sobre eso.

## Desfases y nombres

Cada zona horaria va un número de horas por delante o por detrás de una hora de referencia común llamada UTC (tiempo universal coordinado). Londres está en UTC+0 en invierno, Madrid en UTC+1 y Nueva York en UTC−5. Así, las 15:00 en Londres son las 16:00 en Madrid y las 10:00 en Nueva York.

El desfase por sí solo no basta, porque muchos lugares cambian la hora en verano, y no todos el mismo día. Por eso los ordenadores usan zonas con nombre, como Europe/Madrid o America/New_York. Una zona con nombre incluye todo el historial de cambios de hora de ese lugar, así que da el desfase correcto para cualquier fecha.

## Cómo lo gestiona esta aplicación

- Cada encuesta tiene una sola zona horaria. Empieza siendo la del organizador, que puede cambiarla por cualquier otra.
- Las opciones se escriben en la hora local de esa zona. «10:00 del 3 de marzo, Europe/Madrid» siempre es el mismo momento, aunque entre medias empiece el horario de verano.
- La página de la encuesta indica en qué zona está. Si tu dispositivo está en otra zona, un botón te permite ver todas las horas en la tuya, y también puedes elegir cualquier otra zona o volver a la de la encuesta.
- Cambiar la zona en la que ves las horas solo cambia cómo se muestran. Los momentos en sí no se mueven, así que todos responden sobre los mismos instantes.
- Las opciones de día completo son solo fechas, así que no se convierten.
- Cuando añades una hora a tu calendario, el evento queda en el momento exacto acordado, de modo que tu calendario lo muestra en tu hora local.

## Una trampa habitual

Si creas una encuesta mientras viajas, tu dispositivo puede estar en la zona del lugar que visitas. Revisa la zona de la encuesta antes de compartirla, para que «las 9:00» sean las 9:00 donde de verdad se celebra la reunión.`,
  },
  {
    id: 'hosting-a-poll',
    title: 'Organizar una encuesta, del borrador a la hora confirmada',
    summary: 'Crear, modificar, confirmar y volver a encontrar tus encuestas.',
    group: 'Cómo funciona',
    body: `## Crear una encuesta

1. Pon un título a la encuesta y elige entre horas o días completos.
2. Añade tus opciones. Si has conectado un calendario, las horas en las que ya estás ocupado aparecen sombreadas, y **Sugerir horas** puede rellenar la encuesta con cuatro opciones de tu tiempo libre: solo días laborables, entre las 10:00 y las 16:00 en la zona horaria de la encuesta, y como mucho una por la mañana y otra por la tarde en un mismo día.
3. Inicia sesión con tu Universal ID, o continúa sin él. Sin él, recibes un enlace de administración privado para gestionar la encuesta (mira más abajo), y tu correo electrónico es opcional: añádelo y confírmalo con un código de un solo uso si quieres avisos de respuestas, una página de reserva o encontrar tus encuestas desde otro dispositivo.
4. Comparte el enlace.

## Cambiar de opinión

Justo después de crear una encuesta puedes volver a cambiar las horas, siempre que nadie haya respondido todavía. Mientras editas, a quien abra el enlace se le pide que vuelva en un momento, y no se aceptan respuestas hasta que guardes. Si dejas una edición abierta diez minutos sin guardar, caduca por sí sola y la encuesta se vuelve a abrir.

## Confirmar una hora

Cuando tengas las respuestas, elige la opción ganadora con **Confirmar esta hora**. Solo el organizador puede hacerlo. Todo el que abra el enlace verá entonces un aviso «Hora confirmada» con la hora elegida. Puedes cambiar o deshacer la elección más adelante.

Desde ese aviso puedes:

- Enviar por correo la hora confirmada, con una invitación de calendario adjunta, a todos los que dejaron una dirección. Solo ocurre cuando tú haces clic, nunca de forma automática.
- Usar **Copiar correo** para enviar el mensaje desde tu propio correo, con los destinatarios, el asunto y el texto listos para copiar.
- Añadir la hora a tu propio calendario.

## Añadir a un calendario

Cada resultado, y también el aviso de confirmación, tiene un botón **Añadir al calendario** con Google Calendar, Outlook o un archivo de calendario para aplicaciones como Calendario de Apple. El evento se prepara en tu dispositivo.

## Tu enlace de administración privado

Si creas una encuesta sin iniciar sesión con tu Universal ID, también recibes un enlace de administración privado. No lo compartas y guárdalo en un lugar seguro.

- **Si no indicaste un correo electrónico**, cualquiera que abra el enlace puede gestionar la encuesta: confirmar una hora, cambiarla o eliminarla. Es la única forma de gestionar la encuesta desde otro dispositivo. Abrirlo en otro dispositivo traslada allí la encuesta, así que el dispositivo que usabas antes deja de mostrarla hasta que vuelvas a abrir el enlace en él.
- **Si confirmaste un correo electrónico**, la encuesta pertenece a esa dirección, no al enlace. El enlace solo funciona en un dispositivo donde hayas confirmado la misma dirección.

Este dispositivo recuerda el enlace y, mientras gestione la encuesta, la página de la encuesta te permite volver a copiarlo. Nuestros servidores solo guardan una huella de un solo sentido (un hash), nunca el enlace en sí. Un enlace que abras o guardes con la sesión de tu Universal ID iniciada solo se usa aquí mientras esa cuenta tiene la sesión iniciada.

## Volver a encontrar tus encuestas

En el dispositivo donde las creaste, en un dispositivo donde abriste el enlace de administración de una encuesta, o siempre que hayas iniciado sesión como organizador, la página de creación muestra tus encuestas activas, con cuántas personas han respondido, la hora confirmada si la hay y cuándo caduca cada enlace. Puedes copiar un enlace, eliminar una encuesta o eliminar de una vez todas tus encuestas caducadas.`,
  },
  {
    id: 'poll-options',
    title: 'Páginas de reserva, caducidad, avisos y calendarios',
    summary: 'Para qué sirve cada una de las opciones de «Opciones de esta encuesta».',
    group: 'Cómo funciona',
    body: `Las opciones de la encuesta que estás creando están en tu menú de perfil, en **Ajustar esta app** → **Opciones de esta encuesta**. Solo se aplican a esa encuesta.

## Página de reserva («Solo nosotros dos»)

Para una reunión a solas con una persona. En lugar de recoger la disponibilidad de todos, la persona a quien envías el enlace elige una de tus horas, introduce su nombre y su correo, y la cita queda reservada al momento. Tú no tienes que confirmar nada, y cada uno recibe una invitación de calendario por correo. Si has conectado un calendario que lo permita, la invitación puede salir de tu propio calendario. Puedes cancelar una reserva más tarde, y se avisa a la otra persona. Una página de reserva necesita tu correo electrónico, porque es adonde se envían tus reservas.

## Validez del enlace

El enlace de una encuesta funciona durante 7, 30, 90 o 180 días. No existe a propósito la opción «no caduca nunca», porque estos enlaces se comparten libremente. Cuando el enlace caduca, la encuesta pasa a ser de solo lectura: se puede seguir viendo, pero no se aceptan respuestas nuevas. 30 días después de que caduque el enlace, la encuesta y sus respuestas se eliminan.

## Avisos de respuesta

Marca esta opción para recibir un correo cada vez que responda una persona nueva. Quien cambie una respuesta que ya había dado no genera otro correo. Los avisos no se ofrecen en una página de reserva, porque una reserva siempre te envía un correo de todos modos. Los avisos necesitan tu correo electrónico.

## Tu calendario

Puedes conectar un calendario de Google o de Microsoft. La aplicación lo usa entonces para sombrear las horas en las que ya estás ocupado mientras preparas una encuesta, y para sugerir horas libres. Según el proveedor y el permiso que hayas concedido, también puede mostrar los títulos de los eventos y añadir una hora confirmada a tu calendario. Puedes desconectarlo en cualquier momento, y al hacerlo se elimina la conexión guardada.

## Zona horaria

Cada encuesta tiene una sola zona horaria. Empieza siendo la tuya y puedes elegir cualquier otra. Consulta «Las zonas horarias, explicadas».

## Además

Puedes añadir un lugar, como un enlace de videollamada o una sala, y elegir un color para la página de la encuesta. Si has iniciado sesión con una organización, su logotipo puede aparecer en la página, o puedes añadir el tuyo.`,
  },
  {
    id: 'who-can-see-what',
    title: 'Quién puede ver tu encuesta y tus respuestas',
    summary: 'Qué ve cualquiera con el enlace, qué solo ve el organizador y qué queda en privado.',
    group: 'Privacidad y seguridad',
    body: `Una encuesta de fechas está pensada para compartirse por enlace, así que conviene saber exactamente qué muestra ese enlace.

## Cualquiera con el enlace puede ver

- El título, las opciones, la zona horaria y el lugar de la encuesta, y el color o logotipo que use.
- El nombre de cada participante y si marcó disponible, si es necesario o no disponible en cada opción.
- La hora confirmada, cuando el organizador la haya elegido.

Los enlaces de las encuestas tienen diez caracteres aleatorios, lo que los hace muy difíciles de adivinar. Pero cualquiera a quien reenvíes el enlace puede ver todo lo anterior, así que piensa a quién se lo envías.

## Solo el organizador puede ver

- Las direcciones de correo que los participantes decidieron dejar. Se usan para enviar la hora confirmada y rellenar las invitaciones de calendario, y nunca se muestran a los demás participantes.
- El enlace de administración privado de la encuesta, mientras el organizador no lo comparta. Salvo que el organizador haya confirmado un correo electrónico, cualquiera que lo tenga puede gestionar la encuesta.

## Nadie más ve

- La dirección de correo del organizador, si la indicó. Se guarda para enviarle sus avisos y los correos de reserva, y no aparece en la página de la encuesta.

## Solo tú puedes cambiar tu respuesta

La primera vez que guardas una respuesta, la encuesta entrega a este dispositivo una clave privada para ella. Solo un dispositivo que tenga esa clave puede cambiar o eliminar tus respuestas, así que otra persona que escriba el mismo nombre no puede sobrescribirlas. Bajo tu respuesta guardada, **Tu enlace de edición** lleva esa clave: ábrelo en otro dispositivo para cambiar allí tus respuestas, y no lo compartas, porque cualquiera que lo tenga puede cambiarlas o eliminarlas. **Quitar mis respuestas** quita tus respuestas de la encuesta. Si pierdes el enlace, habla con el organizador: puede eliminar tu respuesta para que puedas responder de nuevo.

Cada nombre solo puede usarse una vez por encuesta, así que si alguien ya respondió con el tuyo, añade una inicial o tu apellido. Las respuestas guardadas antes de que existieran los enlaces de edición aún pueden actualizarse escribiendo exactamente el mismo nombre, hasta que el siguiente guardado las vincule a ese dispositivo.

Para ahorrarte escribir, este dispositivo recuerda el nombre y el correo que usaste la última vez que respondiste, y las claves de las respuestas que diste aquí. Lo que das con la sesión de tu Universal ID iniciada, y las claves de esas respuestas, solo se usan mientras esa cuenta tiene la sesión iniciada. Todos esos datos se quedan en este dispositivo.

## Dejar un correo es opcional

Puedes responder sin dar ninguna dirección de correo. Si dejas una, el organizador podrá enviarte la hora confirmada. Deja el campo en blanco si no quieres; volver a responder con el campo en blanco elimina la dirección que diste antes.`,
  },
  {
    id: 'what-is-stored',
    title: 'Qué se guarda y durante cuánto tiempo',
    summary: 'Dónde están los datos de las encuestas, qué hace la caducidad y qué se envía a quién.',
    group: 'Privacidad y seguridad',
    body: `## En nuestros servidores

Una encuesta tiene que estar en algún sitio al que todos puedan acceder, así que las encuestas y las respuestas se guardan en nuestros servidores. Esto incluye:

- La encuesta en sí: título, opciones, zona horaria, ajustes, el idioma que usaba el organizador y, si lo indicó, su correo.
- Cada respuesta: el nombre indicado, lo que se eligió, cuándo se guardó y una huella unidireccional (un hash) de su enlace de edición. El enlace en sí no se guarda.
- Las direcciones de correo que los participantes decidieron dejar, y el nombre y el correo de quien reserva en una página de reserva, cada una con el idioma que usaba esa persona.
- Un logotipo que haya subido el organizador. La página de la encuesta tiene que mostrarlo, así que la encuesta lleva un enlace de larga duración al logotipo que cualquiera con el enlace de la encuesta puede cargar.
- Si el organizador conectó un calendario, las claves de acceso de esa conexión. Se guardan solo en el servidor, nunca se envían a la aplicación y solo se usan para hacer lo que el organizador pidió. Al desconectar se eliminan.
- En una encuesta con enlace de administración privado, una huella de un solo sentido (un hash) de ese enlace, que sirve para comprobarlo cuando se abre. El enlace en sí no se guarda.
- Para un organizador que no indicó correo electrónico, un identificador de invitado anónimo, sin nombre ni correo, al que pertenece la encuesta.

Todo viaja por conexiones cifradas y está protegido por reglas de acceso. No está cifrado de extremo a extremo, así que nuestros sistemas pueden leerlo técnicamente.

## Durante cuánto tiempo

Cuando caduca el enlace de una encuesta, deja de aceptar respuestas y pasa a ser de solo lectura. No se elimina en ese momento, para que el organizador pueda seguir consultando las respuestas. 30 días después de que caduque el enlace, la encuesta se elimina automáticamente, junto con todo lo que se indica a continuación. El organizador puede eliminarla antes, y su lista de encuestas permite eliminar de una sola vez todas las caducadas.

Eliminar una encuesta elimina con ella sus respuestas, los correos de los participantes y los datos de calendario asociados. Cancelar una reserva elimina el correo de la otra persona, después de que la aplicación haya intentado avisarle.

## Correos

La aplicación solo envía correos en estos casos:

- Un código de un solo uso, cuando un organizador confirma su correo.
- Un aviso de respuesta al organizador, si activó los avisos.
- La hora confirmada a los participantes que dejaron una dirección, solo cuando el organizador hace clic para enviarla.
- Las confirmaciones y cancelaciones de reservas, en una página de reserva.

Cada correo se escribe en el idioma de su destinatario: el que usaba al dejar su dirección, o aquel en el que el organizador creó la encuesta. Los correos se envían a través de un servicio de envío de correo en nuestro nombre.

## En tu dispositivo

Este dispositivo recuerda el nombre y el correo de tu última respuesta, los enlaces de edición de las respuestas que diste aquí, tus ajustes de visualización y, si organizas encuestas, tu sesión y los enlaces de administración privados de las encuestas que creaste o abriste aquí. Los eventos que añades con **Añadir al calendario** se preparan en tu dispositivo. Elegir Google u Outlook abre ese servicio con los datos del evento ya rellenados.

## Tu Universal ID

Los organizadores pueden iniciar sesión con un Universal ID, la cuenta única que comparten las aplicaciones de UNI·SIM, confirmar un correo con un código de un solo uso o simplemente guardar el enlace de administración privado de la encuesta. Responder a una encuesta nunca requiere una cuenta.

## Contar aperturas

En el sitio web, la primera vez que abres la aplicación cada día, suma uno al recuento anónimo de aperturas del día, que se envía tras tu primer clic o pulsación de tecla. Ese recuento solo contiene el nombre de la aplicación y el tipo de plataforma («web» en el sitio): ningún identificador, ninguna cuenta y nada sobre lo que haces. Una marca de «ya contado hoy» se queda en tu dispositivo y nunca se envía. Las aplicaciones para iPhone, Android y escritorio no lo envían. En todas las versiones, si has iniciado sesión con un Universal ID vinculado a una empresa, la aplicación registra una vez por visita que se abrió, nunca lo que hiciste en ella.`,
  },
]

export default articles
