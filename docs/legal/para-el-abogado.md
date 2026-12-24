# Para el abogado

Las dos políticas (`privacidad.md` y `terminos.md`) están publicadas tal como están en Patiamor. Estas son las preguntas que quedan abiertas para quien las revise; el texto de ambas está pensado en lenguaje sencillo a propósito.

## Quién es el responsable

- Patiamor es por ahora un proyecto personal, sin personalidad jurídica y sin fines de lucro: la fundación todavía no existe, así que ambos textos dicen «Patiamor» donde iría el responsable del tratamiento y quien ofrece el servicio, y dan solo un correo de contacto, sin cédula, RNC ni dirección.
- ¿Hace falta nombrar a una persona física mientras tanto, para la Ley 172-13?
- ¿Qué implica esto para los términos, la limitación de responsabilidad y la jurisdicción (tribunales de Santo Domingo, con servicio para todo el país)?

## Datos personales (Ley 172-13)

- El plazo de 10 días hábiles para responder a acceso, rectificación, supresión y oposición está tomado de fuentes secundarias sobre la ley. Confirmar el artículo y si aplica a todos esos derechos.
- Retención: hoy no se borra nada por antigüedad. Las solicitudes terminadas se muestran 30 días a quien adoptó y 90 días al refugio, y después quedan guardadas mientras exista la cuenta. ¿Conviene un plazo máximo? Lo mismo con lo que queda de cada publicación de Instagram leída (enlace, fecha y una huella del texto) y con los datos de un reclamo de página: ningún plazo, solo mientras exista la página o la cuenta. Las fotos de un animal de Instagram que deja de mostrarse sí se borran, a los 30 días; una publicación borrada en Instagram se nota aquí en menos de un día, porque hacen falta dos revisiones seguidas sin verla.
- Transferencias: los proveedores (Cloudflare, Resend, Google si se elige, Sentry sin datos personales) pueden tener servidores en el extranjero, por ejemplo en Estados Unidos.
- Menores: se exigen 18 años; no se verifica la edad más allá de una casilla.
- Particulares que publican: ven nombre, correo y teléfono de quien les envía una solicitud, mientras esté abierta, igual que un refugio. Se les aprueba a mano antes de publicar.

## Animales que salen de Instagram (diciembre de 2026)

Los refugios no quieren publicar dos veces, así que la aplicación lee por la API oficial de Instagram las publicaciones públicas de las cuentas que elige el equipo, y crea una página «sin reclamar» para cada refugio. Las políticas lo explican en una sección nueva cada una. Preguntas abiertas:

- Derechos de autor: copiamos hasta tres fotos de cada publicación de adopción (convertidas, sin datos ocultos) y mostramos fragmentos del texto, siempre con el nombre del refugio y el enlace a la publicación. ¿Basta eso, o hace falta el permiso expreso de cada refugio, o de quien hizo la foto? Hoy el plan es pedir el sí de cada refugio antes de leerlo en producción y anotarlo en un campo interno, pero el programa no lo exige.
- Datos personales de terceros: las fotos pueden mostrar personas, y los textos nombrar a voluntarios o a quien rescató al animal. El programa quita de la historia las frases con usuarios, teléfonos, cuentas de banco o dinero, pero no busca nombres ni caras. ¿Qué base legal hay para tratar esos datos sin su consentimiento, y qué deber de informar tenemos con ellos?
- Rescatistas que son personas, no organizaciones: su usuario, su biografía y sus fotos quedan en una página pública que ellos no pidieron. ¿Cambia algo frente a un refugio constituido? ¿Es suficiente que puedan pedir salir escribiendo a un correo?
- Salir: quitamos la página de un refugio sin reclamar cuando lo pide (animales, fotos y publicaciones guardadas se borran; quedan, ocultos, el nombre de la página, el usuario de Instagram y un registro de la decisión, para no volver a leerlo). ¿Es suficiente, o hay que borrar también eso?
- Inteligencia artificial: un modelo de Cloudflare lee el texto y la primera foto de cada publicación. ¿Hace falta decir algo más sobre la decisión automática (un animal se muestra sin que una persona lo revise cuando la publicación es clara), o sobre que Cloudflare esté en el extranjero?
- Términos de Meta: sus políticas piden su permiso previo para mostrar o importar contenido de usuarios, y el aviso de que Instagram y Meta no son socios está en las dos políticas y en los términos. ¿Algo más que deba decir el texto frente a Meta, o frente a los refugios, si Meta no aprueba el uso?
- Información equivocada o desactualizada: los términos dicen que no respondemos por lo que digan esas publicaciones y piden confirmar con el refugio. ¿Basta para la responsabilidad por un animal mal descrito (por ejemplo, un dato de salud mal leído)?
- Reclamar una página: se aprueba con un código en la biografía de Instagram, sin otra verificación, y quien reclama pasa a ser dueño verificado, con cuentas de donación públicas. ¿Qué responsabilidad tenemos si alguien reclama una página que no maneja? Los datos del reclamo (teléfono, unas palabras) se guardan mientras exista la cuenta de la persona.

## Términos

- Cuota de adopción: hasta RD$2,000 para refugios (ampliable por el equipo), y ninguna para particulares.
- Moderación y suspensión de refugios, con una revisión que se puede pedir desde la aplicación (hasta tres cada 90 días).
- La limitación de responsabilidad («tal cual», sin garantía sobre animales, acuerdos entre personas ni interrupciones): revisar su alcance según el derecho dominicano.
