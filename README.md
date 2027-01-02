# MiMuR — Mi Músico Reservado

PWA para descubrir músicos, enviar solicitudes de contratación y gestionar ofertas y reservas. El desarrollo activo se realiza en la rama `work/mimur-dev-supabase-alignment` y se revisa mediante el PR #2 hacia `develop`.

## Estado de esta rama

- Frontend conectado al proyecto Supabase de pruebas: `hzkaiqurrzqngzanmppg`.
- Catálogo con perfiles de demostración y perfiles reales aprobados que se consultan desde Supabase.
- Autenticación de clientes y músicos mediante Supabase Auth.
- Solicitudes de eventos, distribución a músicos compatibles y cotizaciones.
- En solicitudes nuevas `v2`, el presupuesto del cliente es el máximo total que incluye honorarios, traslado, comisión MiMuR e IVA de la comisión; las solicitudes antiguas `legacy` conservan su comportamiento histórico.
- Ofertas históricas `legacy`: conservan las reglas anteriores (10% estándar / 15% urgente) y sus importes; no deben reinterpretarse ni migrarse automáticamente.
- Cotizaciones nuevas `v2`: política provisional en `mimur_private.commercial_policy` de 13% de comisión más 16% de IVA sobre la comisión. La política permanece en estado `draft`; no debe tratarse como tarifa comercial definitiva ni activarse en producción sin aprobación.
- Inicio con mapa abstracto de músicos: marcadores de avatar sobre ubicaciones públicas aproximadas, sin calles, nombres de vialidades ni direcciones.
- La ubicación base exacta del músico permanece privada; un trigger genera una referencia pública desplazada aleatoriamente entre 1.5 y 3.5 km. El mapa solo consulta la RPC pública `mimur_musician_map`, que entrega el punto aproximado.
- Las coordenadas exactas del recinto/evento y el teléfono del cliente no son seleccionables directamente desde el navegador por clientes ni músicos asignados; se conservan para lógica interna. Regla funcional pendiente de implementar con el chat interno: revelar la dirección exacta al músico solo cuando la reserva esté confirmada; nunca exponer teléfonos ni coordenadas privadas en el catálogo o antes de esa condición.
- El chat interno todavía no está implementado en esta rama; no se debe presentar como disponible hasta completar sus tablas, RPC de autorización, Realtime y pruebas de participantes.
- En solicitudes nuevas `v2`, el panel del músico muestra solo el máximo que puede recibir incluyendo viáticos; no muestra el presupuesto total del cliente ni el desglose de comisión/IVA.
- Consulta de disponibilidad y agenda del músico.
- Registro de la zona horaria IANA de cada evento; la hora se presenta en la zona elegida por el cliente.
- Consulta pública de disponibilidad y bloqueos de agenda del músico con selección de zona horaria mexicana; los límites de cada día se convierten a UTC respetando cambios estacionales, en lugar de asumir un desplazamiento fijo de seis horas.
- El perfil del músico permite configurar y mostrar un radio de servicio (10–200 km). Se pueden guardar coordenadas de la ubicación base del músico y del recinto, y la distribución aplica distancia geográfica Haversine cuando ambas están disponibles; si faltan coordenadas, conserva la coincidencia de municipio/zona como alternativa.
- Flujo de contratación y registro de pagos de prueba. El checkout actual usa preferencias Checkout Pro con el token de prueba de la plataforma; **no acredita Split de Pagos ni retención de `marketplace_fee` mediante el OAuth de cada músico**. La tarifa de procesamiento de Mercado Pago tampoco está confirmada ni incluida en el cálculo `v2`.
- OAuth de al menos un músico de prueba completado y tokens guardados cifrados en el esquema privado; todavía falta usar el token OAuth del músico para crear una orden marketplace y verificar la distribución de fondos.
- PWA con manifest y service worker.

## Desarrollo y seguridad

- No apuntar esta rama al proyecto de producción ni copiar secretos privados al frontend.
- La clave publishable de Supabase puede estar en el cliente; nunca incluir `service_role`, access tokens privados ni credenciales OAuth.
- Las migraciones específicas de pruebas están en `supabase/sandbox/migrations/`. Aplicarlas únicamente al proyecto de pruebas correspondiente. La migración `20261230100000_add_private_safe_map_and_musician_payout_cap.sql` fue aplicada directamente en TEST y sus permisos fueron verificados.
- Mantener el proyecto histórico como respaldo; no aplicar allí migraciones de desarrollo.
- Las reservas y pagos históricos no deben modificarse durante pruebas de nuevas reglas.
- Los pagos reales no están habilitados.

## Validación automatizada

GitHub Actions ejecuta `node --check app.js` y `node --check sw.js` en cada push a ramas de trabajo y en pull requests hacia `develop`. Esta comprobación valida sintaxis JavaScript; no sustituye las pruebas de navegador ni confirma la integración de pagos.

## Pruebas manuales pendientes

1. Crear cuenta de cliente y confirmar correo.
2. Iniciar sesión, cerrar sesión y recuperar contraseña.
3. Registrar/iniciar sesión como músico y editar su perfil.
4. Consultar mapa de inicio, filtros en Explorar y perfiles; verificar que el mapa no contiene calles ni datos exactos.
5. Registrar ubicación base de músico desde su perfil y confirmar que solo se publica la referencia desplazada.
6. En solicitudes v2, verificar que el músico solo ve el máximo de recepción con viáticos incluidos.
5. Consultar agenda, bloquear horarios y comprobar disponibilidad.
6. Enviar una solicitud y verificar su distribución.
7. Responder una oferta como músico y revisar honorarios, comisión y total.
8. Confirmar contratación como cliente y comprobar folio, plazos y pagos; validar por separado las rutas `legacy` y `v2`.
9. Verificar que las solicitudes creadas por el frontend publicado guarden `budget_includes_all_costs=true`; la publicación de vista previa debe actualizarse independientemente de GitHub Actions.
10. Probar eventos con diferentes zonas horarias y cambios de horario estacional.
11. Completar pruebas integrales del cálculo de distancia y del permiso de geolocalización en Android; verificar casos con coordenadas faltantes y municipios limítrofes.
12. Implementar y validar el flujo marketplace de Mercado Pago: OAuth de cada músico, orden con el modelo de procesamiento admitido, comisión MiMuR calculada en servidor, webhook firmado y conciliación idempotente. El Checkout Pro actual solo prueba el checkout de plataforma y no sustituye Split de Pagos.

## Nota sobre el catálogo

Los perfiles identificados como demostración son contenido de muestra; no representan músicos contratables. Los perfiles reales dependen de la aprobación y de los datos disponibles en el proyecto de pruebas.

## Revisión de seguridad en Supabase TEST

- Las tablas privadas de `mimur_private` mantienen RLS activo, sin políticas y sin privilegios de tabla para `anon` ni `authenticated`; su acceso queda reservado al backend privilegiado.
- `public.booking_payment_attempts` y `public.mimur_redistribution_queue` también tienen RLS activo, sin políticas y sin privilegios de tabla para `anon` ni `authenticated`; no se deben abrir al cliente.
- El asesor marca siete RPC `SECURITY DEFINER` ejecutables por `authenticated`. Se inspeccionaron sus definiciones: todas requieren una sesión autenticada y las funciones que mutan ofertas/reservas validan la propiedad correspondiente. `musician_busy_hours` solo devuelve intervalos ocupados del músico aprobado. Se mantienen como endpoints de aplicación, pero requieren pruebas de autorización negativas y positivas antes de producción.
- El asesor no reporta funciones de esos grupos ejecutables por `anon`. No se modificaron grants ni políticas durante esta revisión.
- La protección de contraseñas filtradas sigue deshabilitada y debe activarse desde Auth cuando se valide el impacto en las cuentas de prueba.
- La búsqueda de código de GitHub para el nombre del secreto OAuth no encontró coincidencias; esto no sustituye un escaneo completo del historial de Git.
