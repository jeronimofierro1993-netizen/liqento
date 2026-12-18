# LIQENTO en navegador

En la carpeta `app`, con Node 22.18 o posterior, instalá con `npm ci`. Ejecutá `npm run web` para desarrollo o `npm run build:web` para generar el sitio estático en `dist/`. Publicá el contenido desde la raíz por HTTPS. Reservá HTTP para el desarrollo local. Las secciones usan enlaces con hash, por ejemplo `/#liquidez`.

Metro elige `entry.web.tsx` para navegador y `entry.js` para Android. La versión web reutiliza los cálculos de liquidez, el lector de Whirlpool, el calendario de mercado, las unidades de tokens y las cotizaciones de Jupiter de la app. Las pantallas de Android mantienen su adaptador móvil.

## Datos y límites

- Si se define `EXPO_PUBLIC_API_URL`, se usan los endpoints de mercados e historial de LIQENTO. El servidor debe permitir el origen web. En su ausencia se consulta la API pública de CoinGecko sin claves. El catálogo local y los historiales de reserva son instantáneas del 18 de diciembre de 2026, con sus marcas de tiempo. La interfaz indica cuándo usa precios de referencia. Las series de 7 días de respaldo usan intervalos horarios aproximados.
- Los 12 mints de xStocks del catálogo y sus decimales proceden de activos verificados de Jupiter. El precio se obtiene por ID de CoinGecko. Las respuestas de precios no cambian mints. Revisá el catálogo y la procedencia antes de ampliar pares.
- Se consulta Solana por `EXPO_PUBLIC_RPC_URL` o por PublicNode. Se leen el SOL nativo y las cuentas asociadas estándar de USDC, USDT y xStocks del catálogo en grupos de hasta diez. El total de saldos no incluye otras cuentas, posiciones LP, staking ni historial del teléfono. Las posiciones verificadas se muestran aparte. La web no descubre extensiones ni conecta billeteras. Solo se consulta una dirección al confirmar el formulario. La dirección permanece en memoria hasta quitarla o recargar. El nodo RPC ve la dirección consultada y la IP de origen. Si abrís el enlace a Solscan, ese sitio también recibe la dirección.
- En Invertir, la cotización es informativa y se firma en el sitio de Jupiter. Se abre el par y el usuario vuelve a ingresar y verificar el importe. No se importan claves ni se construyen transacciones desde esta interfaz.
- Los favoritos y simulaciones se guardan en el navegador. Guardian compara los rangos guardados con el precio confirmado del pool al abrir Mi cartera. Si el precio no está disponible, el estado queda pendiente.
- Los logos de mercado provienen de CoinGecko y la fuente Inter conserva su licencia en `public/Inter-LICENSE.txt`. Los archivos del sitio son públicos para quien tenga acceso a la página. Nunca incluir claves API, credenciales ni direcciones personales en el paquete.

## Depósito asistido en Orca

El piloto usa [SOL/USDC de Orca en Solana](https://www.orca.so/pools/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE). El 0,04 % identifica la comisión de intercambio del pool. El rendimiento de una posición es variable.

1. Abrí **Liquidez** y elegí **Precio de Orca**. Se lee la cuenta confirmada cada 30 s con la pantalla visible. Se validan programa, dirección, configuración, par, comisión, separación de ticks, liquidez y coherencia entre precio y tick. El tiempo de lectura es local. Un nodo atrasado puede devolver un estado antiguo.
2. Indicá el presupuesto total en USDC y elegí el rango amplio, el estrecho o **Personalizado**. El precio actual debe quedar adentro. Los límites se ajustan hacia afuera a ticks válidos. El precio manual y los escenarios guardados permiten simular. Para preparar un depósito hay que volver al precio del pool.
3. En **Preparar depósito**, LIQENTO estima con cuántos USDC se compraría SOL. Solo se envía a Jupiter el importe de esa parte, el par y la tolerancia. La comparación vence a los 30 s y se puede pedir otra. La consulta es opcional para continuar porque Orca vuelve a cotizar. La revisión del depósito vence a los 60 s de leer el pool. Ante un error, una lectura anterior o una salida de rango, volvé a consultar. Con una dirección activa se revisan también el saldo asociado de USDC y el SOL nativo disponible.
4. **Continuar en Orca** abre el pool en otra pestaña. Hay que copiar por separado el mínimo, el máximo y el monto total, con punto decimal y sin separadores de miles. En Orca, verificá la orientación en USDC por SOL, elegí rango personalizado, activá Autoswap e ingresá el total solo en el campo USDC. Revisá el redondeo, la ruta, los mínimos, los costos y el saldo de SOL antes de aceptar en Orca. La web de LIQENTO no recibe la firma ni asume que se depositó.
5. En **Consultar saldos**, indicá una dirección pública de Solana. En **Mi cartera**, **Buscar posiciones** envía esa dirección a Jupiter para localizar posibles NFT de posición. Jupiter ve la IP y la dirección en la URL de la consulta. El nodo RPC recibe las direcciones de las posiciones y sus cuentas de token. No se toma el saldo informado por Jupiter como prueba de titularidad. También se puede elegir **Consultar una posición por su dirección**. Ese camino usa solo el nodo RPC, admite la dirección pública de la posición o el mint del NFT y verifica las cuentas asociadas de la billetera. La búsqueda se repite cada minuto con la pantalla activa. Elegí **Detener seguimiento**, salí de la sección o quitá la dirección para frenar las actualizaciones.

Se revisan hasta 30 candidatos por búsqueda en lotes de hasta diez cuentas. Los índices pueden omitir NFT. Si falta una posición, usá su dirección. Se comprueban titularidad, cantidad unitaria, dirección derivada de la posición, programa, par y ticks. Solo se muestran posiciones individuales con liquidez positiva en este pool. Las posiciones agrupadas, depositadas en terceros y otros pools quedan afuera. El capital estimado en SOL y USDC excluye comisiones pendientes, incentivos y gastos. Un resultado parcial o una falla del nodo requiere contrastar la cartera en Orca.

En Android, la pantalla de liquidez usa la misma preparación y abre Orca en el navegador. El seguimiento se inicia con **Find positions** para la cuenta seleccionada y usa el RPC móvil. La app no automatiza cobros, retiros ni rebalanceos de LP.

## Verificación

Desde `app` ejecutá `npm run test:web`, `npm run test:liquidity`, `npx tsc --noEmit` y `npm run build:web`.

Probá buscar NVIDIA, marcar y desmarcar favoritos, invertir SOL/USDC y revisar una cotización sin firmar. En Liquidez, usá un precio manual de 100 y un monto de 10000. Guardá una suba del 40 %, recargá Mi cartera y reabrí el caso. La posición simulada debe contener cerca de 10590,17 USDC y 0 SOL. Probá los siguientes casos sin usar fondos.

1. En **Consultar saldos**, elegí **Ver un ejemplo sin dirección**. Deben verse 1,5 SOL y 250 USDC ficticios. Cerrá el ejemplo desde el menú de la cabecera.
2. Pegá un texto de prueba de 88 caracteres o una dirección 0x. Debe rechazarse la entrada completa. Nunca uses una clave real para hacer la prueba.
3. Consultá una cuenta pública de Solana de prueba. Verificá el nombre del nodo antes de confirmar, comprobá los saldos y probá **Quitar dirección**. Repetí la consulta y recargá. La cuenta no debe reaparecer.
4. En todo el recorrido, la app web no debe abrir una extensión ni pedir permisos. Ante una alerta, cancelá. Si ya había una autorización de una versión anterior, quitar la dirección de esta vista no cambia los permisos de la extensión.
5. Probá rangos invertidos y fuera de precio, una lectura vencida, un presupuesto con seis decimales y el modo manual. Comprobá la dirección de destino y cerrá antes de firmar. Con una cuenta sin posiciones, verificá que un error de red no se presente como cero posiciones.
6. Antes de habilitar una firma propia, contrastá una posición real autorizada en Orca y un dispositivo Android. Simulá las instrucciones completas de apertura y salida, revisá costos y mínimos, manejá rechazo, vencimiento y reintentos sin duplicar depósitos. Verificá la confirmación en cadena. La prueba automatizada de posición con saldo usa datos sintéticos y un estado público del pool.

## Controles de la versión web

- El lector general valida cada solicitud de Solana y admite `getAccountInfo` para el precio y `getMultipleAccounts` para saldos y posiciones. La búsqueda voluntaria en web consulta el índice de Jupiter y valida cada resultado en Solana. En Android se usa `getTokenAccountsByOwner` para los dos programas SPL. Los proveedores públicos pueden aplicar restricciones por método y por origen. Para producción, probar un RPC propio con límites y origen definidos sin exponer claves privadas. La lectura usa HTTPS, sin redirecciones ni credenciales. La validación de una dirección verifica el formato y no prueba que la cuenta le pertenezca a quien consulta. Cualquier valor de 32 bytes con el mismo formato resulta indistinguible de una dirección pública.
- El módulo para armar transacciones de Jupiter queda en Android. En Invertir, la web comparte el cotizador y abre Jupiter solo con cotización vigente. En Liquidez, la revisión depende del precio confirmado de Orca y puede continuar sin la comparación opcional. Cada usuario debe revisar la operación en el destino.
- Usá `npm run build:web` para publicar. El comando incorpora la política de contenido, la política de referencia y la huella SHA-384 del script principal. También rechaza indicadores conocidos de conexión o armado de swaps. El control de cadenas detecta regresiones puntuales. No certifica dependencias ni sustituye una auditoría.
- El navegador solo carga scripts locales y permite las conexiones de datos configuradas al compilar. No incluyas secretos en las URL públicas. El desarrollo con Expo no aplica la política del archivo exportado.

## Dominio propio y verificación de la entrega

1. Confirmá qué dominio y zona DNS controla el equipo. Revisá que el subdominio elegido esté libre y conservá una copia de los registros previos. Usá una dirección estable de la marca. El dominio de ejemplo de abajo es ficticio.
2. Vinculá ese nombre al sitio publicado. Para un subdominio, copiá el CNAME exacto que entregue el proveedor y añadí los registros de validación que solicite. Para el dominio raíz, usá los valores A que indique el proveedor. No apuntes al azar a la dirección de prueba. Evitá tocar correo, raíz u otros servicios que estén en uso.
3. Esperá el estado activo de dominio y certificado. Anotá la huella que imprimió la compilación aprobada. Desde `app`, ejecutá `npm run verify:domain -- app.example.com sha384-…` con el nombre real y la huella completa. El comando comprueba HTTPS sin redirecciones, la presencia de controles en el HTML y los bytes del script. Para comparar, usá la huella del build de confianza, nunca una copiada del destino a verificar.
4. Validá la cartera y las cotizaciones desde el nuevo origen. Si se usa un backend propio, revisá CORS para ese origen. El almacenamiento de favoritos y simulaciones pertenece al origen anterior y no se migra automáticamente. Si falla la verificación, conservá el modo de solo lectura y revisá los registros o restablecé los anteriores antes de anunciar la URL.

## Revisión de alertas de billetera

- Guardá la URL exacta, el momento, la versión del navegador y de la extensión, el texto del aviso y una captura recortada sin datos de cuenta. No aceptes el aviso para reproducirlo.
- Consultá el [verificador recomendado por MetaMask](https://metamask.github.io/eth-phishing-detect/) para cada origen. Un resultado sin bloqueo solo describe ese control. Un cambio de dominio tampoco resuelve por sí mismo la causa.
- Usá el [canal oficial de soporte](https://support.metamask.io/) para pedir revisión de la clasificación de conexión. La [guía de sitios señalados](https://support.metamask.io/stay-safe/safety-in-web3/deceptive-site-ahead-when-trying-to-connect-to-a-site/) también enlaza un canal público. Nunca incluyas claves, datos privados ni permisos del equipo en un envío.
- Antes de considerar otra versión con extensiones, revisá el resultado del proveedor y probá por separado con un perfil aislado, extensión oficial actualizada y una cuenta de prueba sin fondos. Comprobá origen, permiso solicitado, rechazo, cambio de cuenta, desconexión y ausencia de firmas automáticas. Si vuelve a aparecer una advertencia, mantené la consulta por dirección.
