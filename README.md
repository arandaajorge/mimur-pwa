# MiMuR · Mi músico reservado

MiMuR conecta a clientes con músicos para eventos. El frontend es una PWA estática que usa Supabase para cuentas, catálogo, favoritos, solicitudes, cotizaciones y reservas.

- [Sitio en GitHub Pages](https://arandaajorge.github.io/mimur-pwa/)
- [Archivos de marca](assets/marca/README.md)

## Desarrollo local

Con Python 3, ejecuta `python -m http.server 3000` desde la raíz y abre `http://localhost:3000`. En Windows también puedes usar `py -m http.server 3000`. La instalación de la PWA y el service worker requieren HTTPS o localhost.

La URL de Supabase en `app.js` apunta al proyecto de MiMuR. Usa un proyecto de pruebas para crear cuentas, solicitudes o reservas de prueba. `supabase_schema.sql` es un esquema histórico del prototipo y no reproduce la base actual.

## Pagos

La aplicación muestra folio, total, anticipo, saldo y fecha límite cuando corresponde. La función `mimur-crear-orden` valida la reserva y el anticipo. El cobro en línea requiere conectar Mercado Pago y verificar la confirmación del proveedor antes de habilitarlo.
