# LIQENTO en navegador

En la carpeta `app`, con Node 22.18 o posterior, instalá con `npm ci`. Ejecutá `npm run web` para desarrollo o `npm run build:web` para generar el sitio estático en `dist/`. Publicá el contenido desde la raíz por HTTPS. Reservá HTTP para el desarrollo local. Las secciones usan enlaces con hash, por ejemplo `/#liquidez`.

Metro elige `entry.web.tsx` para navegador y `entry.js` para Android. La versión web reutiliza los cálculos de liquidez, el lector de Whirlpool, el calendario de mercado, las unidades de tokens y las cotizaciones de Jupiter de la app. Las pantallas de Android mantienen su adaptador móvil.

## Datos y límites

- Si se define `EXPO_PUBLIC_API_URL`, se usan los endpoints de mercados e historial de LIQENTO. El servidor debe permitir el origen web. En su ausencia se consulta la API pública de CoinGecko sin claves. El catálogo local y los historiales de reserva son instantáneas del 18 de diciembre de 2026, con sus marcas de tiempo. La interfaz indica cuándo usa precios de referencia. Las series de 7 días de respaldo usan intervalos horarios aproximados.
- Los 12 mints de xStocks del catálogo y sus decimales proceden de activos verificados de Jupiter. El precio se obtiene por ID de CoinGecko. Las respuestas de precios no cambian mints. Revisá el catálogo y la procedencia antes de ampliar pares.
- Se consulta Solana por `EXPO_PUBLIC_RPC_URL` o por PublicNode. Se leen el SOL nativo y las cuentas asociadas estándar de USDC, USDT y xStocks del catálogo en grupos de hasta diez. El total de saldos no incluye otras cuentas, posiciones LP, staking ni historial del teléfono. Las posiciones verificadas se muestran aparte. La web no descubre extensiones ni conecta billeteras. Solo se consulta una dirección al confirmar el formulario. La dirección permanece en memoria hasta quitarla o recargar. El nodo RPC ve la dirección consultada y la IP de origen. Si abrís el enlace a Solscan, ese sitio también recibe la dirección.
- En Invertir, la cotización es informativa y se firma en el sitio de Jupiter. Se abre el par y el usuario vuelve a ingresar y verificar el importe. La sección Invertir no solicita claves ni construye transacciones en el navegador.
- Los favoritos y simulaciones se guardan en el navegador. Guardian compara los rangos guardados con el precio confirmado del pool al abrir Mi cartera. Si el precio no está disponible, el estado queda pendiente.
- Los logos de mercado provienen de CoinGecko y la fuente Inter conserva su licencia en `public/Inter-LICENSE.txt`. Los archivos del sitio son públicos para quien tenga acceso a la página. Nunca incluir claves API, credenciales ni direcciones personales en el paquete.

## Depósito integrado de liquidez

El piloto usa [SOL/USDC de Orca en Solana](https://www.orca.so/pools/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE). El 0,04 % identifica la comisión de intercambio del pool. El rendimiento de una posición es variable.

1. Abrí **Liquidez** y elegí **Precio de Orca**. Se lee la cuenta confirmada cada 30 s con la pantalla visible. Se validan programa, dirección, configuración, par, comisión, separación de ticks, liquidez y coherencia entre precio y tick. El tiempo de lectura es local. Un nodo atrasado puede devolver un estado antiguo.
2. Indicá el presupuesto total en USDC y elegí el rango amplio, el estrecho o **Personalizado**. El precio actual debe quedar adentro. Los límites se ajustan hacia afuera a ticks válidos. El precio manual y los escenarios guardados permiten simular. Para preparar un depósito hay que volver al precio del pool.
3. En **Preparar depósito** se calcula el reparto con enteros a partir del precio Q64.64. El cambio usa el mismo Whirlpool. El mínimo de SOL tolera un desvío total de 0,5 % respecto del precio del pool, incluyendo comisión e impacto. El usuario limita la suma de la conversión y el aporte en USDC. El depósito usa como máximo el mínimo de SOL exigido al cambio. Es normal que sobre SOL o USDC. Jupiter recibe solo el importe y el par como comparación, nunca proporciona instrucciones de ejecución.
4. **Comprobar en Solana** abre el formulario de dirección pública. **Simular con mi dirección** verifica la red, el saldo de USDC de la cuenta asociada, los ticks y una simulación de las instrucciones completas. Hace falta una billetera con fondos para una simulación positiva. El nodo ve las cuentas y la transacción sin firmas. Se verifica la posición resultante y la titularidad del NFT, el gasto en USDC y el costo en SOL. En la web pública la revisión termina ahí. La opción Android del QR copia monto y límites a LIQENTO sin enviar una orden, una dirección de billetera ni una firma. Requiere instalar la compilación actualizada en Android.
5. En **Consultar saldos**, indicá una dirección pública de Solana. En **Mi cartera**, **Buscar posiciones** envía esa dirección a Jupiter para localizar posibles NFT de posición. Jupiter ve la IP y la dirección en la URL de la consulta. El nodo RPC recibe las direcciones de las posiciones y sus cuentas de token. No se toma el saldo informado por Jupiter como prueba de titularidad. También se puede elegir **Consultar una posición por su dirección**. Ese camino usa solo el nodo RPC, admite la dirección pública de la posición o el mint del NFT y verifica las cuentas asociadas de la billetera. La búsqueda se repite cada minuto con la pantalla activa. Elegí **Detener seguimiento**, salí de la sección o quitá la dirección para frenar las actualizaciones.

Se revisan hasta 30 candidatos por búsqueda en lotes de hasta diez cuentas. Los índices pueden omitir NFT. Si falta una posición, usá su dirección. Se comprueban titularidad, cantidad unitaria, dirección derivada de la posición, programa, par y ticks. Solo se muestran posiciones individuales con liquidez positiva en este pool. Las posiciones agrupadas, depositadas en terceros y otros pools quedan afuera. El capital estimado en SOL y USDC excluye comisiones pendientes, incentivos y gastos. Un resultado parcial o una falla del nodo requiere contrastar la cartera en Orca.

En Android se vuelve a leer el pool al revisar el rango. El usuario elige **Simulate deposit** y luego revisa el pedido en su billetera. La app comprueba que siga siendo la misma cuenta y que el mensaje conserve exactamente los bytes simulados. Solo la clave temporal del mint se genera dentro de LIQENTO. El NFT queda a nombre de la billetera. El seguimiento se inicia con **Find positions** y usa el RPC móvil. Los cobros y rebalanceos automáticos quedan fuera del piloto.

## Implementación y límites para revisión

La ruta de `lib/orca-deposit.ts` está limitada a SOL/USDC en Mainnet. Usa las instrucciones de [Whirlpools](https://github.com/orca-so/whirlpools) con los formatos de `@orca-so/whirlpools-sdk@0.22.0`. Revalidar el programa y la disposición de cuentas ante un cambio de protocolo.

- El swap B→A, la creación de posición con Token-2022 y el aporte limitado por cantidades se ejecutan en una sola transacción v0. Si hay que crear la cuenta asociada de WSOL, el alta debe fallar si la cuenta ya existe. Solo se cierra la cuenta que la propia transacción crea. Un saldo previo en WSOL se conserva. La red puede cobrar el procesamiento incluso si el resto se revierte.
- Esta versión rechaza rangos que requieren crear nuevas matrices de ticks. Usa el mismo pool para el swap, sin buscar otra ruta ni prioridad dinámica. Un depósito grande puede exceder el impacto admitido. Los saldos de USDC que estén fuera de la cuenta asociada no se incluyen.
- La revisión vence a los 60 s de leer el pool y la autorización vence a los 30 s de la simulación o antes si pierde vigencia el precio o el bloque. Los plazos se verifican antes de transmitir. El programa impone límites de precio y monto durante la ejecución. Puede haber pequeños cambios entre la simulación y la confirmación.
- `lib/submit-deposit.ts` guarda la firma y dirección de la posición antes del envío. Usa una única transmisión sin reintento automático de la app. Si falta respuesta, se consulta la firma. Solo se muestra éxito después de verificar confirmación y liquidez positiva en la posición. El registro pendiente queda en AsyncStorage en Android y en la sesión de la pestaña para la compilación web con firma. Si no hay certeza, verificá la firma en Solana antes de repetir, incluso tras borrar datos o cambiar de equipo.
- Se verifica la firma Ed25519 de la cuenta sobre los bytes simulados antes de registrar el envío. Si la altura finalizada supera la vigencia del bloque, se vuelve a consultar el historial y la cuenta de la posición. Si ambos están ausentes con datos actualizados, se indica vencimiento sin confirmación. Para descartar ese comprobante el usuario debe verificar que no se haya abierto la posición. No se vuelve a enviar.
- El control contra duplicados es local. Antes de una apertura general hay que probar concurrencia entre pestañas, recuperación al reiniciar con un envío incierto, caducidad y cierre de posiciones. También faltan pruebas con billeteras físicas, QR en Android, verificación independiente y la resolución de la alerta de extensión.

### Compilaciones

`npm run build:web` genera la versión de consulta y simulación en `dist`. El paquete predeterminado excluye el adaptador de firma y comprueba que no se hayan incorporado permisos de extensión. La web pública actual usa este perfil.

La compilación con firma es independiente. Después de verificar dominio, proveedor de RPC y reputación, desde `app` se puede probar `node scripts/build-wallet.mjs https://app.example.com` cambiando el origen por el revisado. Genera `dist-wallet` y exige un origen HTTPS exacto. El ejemplo no es un dominio operativo. Registrar la huella del paquete. Solo se activa desde la ventana superior de ese origen, al solicitar una billetera compatible con Solana Wallet Standard, transacciones v0 y firma previa al envío. La variante de firma no fue publicada. Validar primero en un entorno controlado con la extensión oficial y sin fondos. El control de dominio de la versión pública espera un paquete de solo lectura.

### Prueba de integración local

Para repetir el ensayo, instalá las herramientas en una carpeta aislada y ejecutá desde `app` con Node 24.

```sh
npm install --prefix /tmp/liqento-vm --ignore-scripts --no-audit --no-fund litesvm@1.6.4 @solana/kit@8.6.0
node --experimental-strip-types test/orca-vm.mjs /tmp/liqento-vm
```

La prueba descarga el programa público de Orca y una lectura del pool. Los tokens, la billetera, las firmas, la ejecución y la confirmación se simulan en LiteSVM. Prueba 1, 50,000001 y 1.000 USDC, más un error en la última instrucción de Orca para comprobar que se revierten la conversión y la apertura. Requiere disponibilidad del RPC y cuentas de ticks ya inicializadas. Los importes de la ejecución local no son una cotización de producción.

## Verificación

Desde `app` ejecutá `npm run test:web`, `npm run test:liquidity`, `npx tsc --noEmit` y `npm run build:web`.

Probá buscar NVIDIA, marcar y desmarcar favoritos, invertir SOL/USDC y revisar una cotización sin firmar. En Liquidez, usá un precio manual de 100 y un monto de 10000. Guardá una suba del 40 %, recargá Mi cartera y reabrí el caso. La posición simulada debe contener cerca de 10590,17 USDC y 0 SOL. Probá los siguientes casos sin usar fondos.

1. En **Consultar saldos**, elegí **Ver un ejemplo sin dirección**. Deben verse 1,5 SOL y 250 USDC ficticios. Cerrá el ejemplo desde el menú de la cabecera.
2. Pegá un texto de prueba de 88 caracteres o una dirección 0x. Debe rechazarse la entrada completa. Nunca uses una clave real para hacer la prueba.
3. Consultá una cuenta pública de Solana de prueba. Verificá el nombre del nodo antes de confirmar, comprobá los saldos y probá **Quitar dirección**. Repetí la consulta y recargá. La cuenta no debe reaparecer.
4. En todo el recorrido, la app web no debe abrir una extensión ni pedir permisos. Ante una alerta, cancelá. Si ya había una autorización de una versión anterior, quitar la dirección de esta vista no cambia los permisos de la extensión.
5. Probá rangos invertidos y fuera de precio, una lectura vencida, un presupuesto con seis decimales y el modo manual. Verificá que la revisión no abra una pestaña de Orca ni solicite firma en la web pública. Con una cuenta sin posiciones, verificá que un error de red no se presente como cero posiciones.
6. Antes de publicar la variante de firma, contrastá una posición autorizada en Orca y un dispositivo Android. Revisá rechazo, vencimiento, costos, mínimos, confirmación en cadena y recuperación tras interrupciones. La prueba automatizada de posición con saldo usa datos sintéticos y un estado público del pool.

## Controles de la versión web

- El cliente de simulación agrega únicamente lectura del identificador de red, bloque, costo del mensaje y simulación sin firmas. El lector general valida cada solicitud de Solana y admite `getAccountInfo` para el precio y `getMultipleAccounts` para saldos y posiciones. La búsqueda voluntaria en web consulta el índice de Jupiter y valida cada resultado en Solana. En Android se usa `getTokenAccountsByOwner` para los dos programas SPL. Los proveedores públicos pueden aplicar restricciones por método y por origen. Para producción, probar un RPC propio con límites y origen definidos sin exponer claves privadas. La lectura usa HTTPS, sin redirecciones ni credenciales. La validación de una dirección verifica el formato y no prueba que la cuenta le pertenezca a quien consulta. Cualquier valor de 32 bytes con el mismo formato resulta indistinguible de una dirección pública.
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
