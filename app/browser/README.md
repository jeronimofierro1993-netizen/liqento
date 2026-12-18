# LIQENTO en navegador

En la carpeta `app`, con Node 22.18 o posterior, instalá con `npm ci`. Ejecutá `npm run web` para desarrollo o `npm run build:web` para generar el sitio estático en `dist/`. Servilo por HTTP o HTTPS desde la raíz del dominio. Las secciones usan enlaces con hash, por ejemplo `/#liquidez`.

Metro elige `entry.web.tsx` para navegador y `entry.js` para Android. La versión web reutiliza los cálculos de liquidez, el lector de Whirlpool, el calendario de mercado, las unidades de tokens y las cotizaciones de Jupiter de la app. Las pantallas de Android mantienen su adaptador móvil.

## Datos y límites

- Si se define `EXPO_PUBLIC_API_URL`, se usan los endpoints de mercados e historial de LIQENTO. El servidor debe permitir el origen web. En su ausencia se consulta la API pública de CoinGecko sin claves. El catálogo local y los historiales de reserva son instantáneas del 18 de diciembre de 2026, con sus marcas de tiempo. La interfaz indica cuándo usa precios de referencia. Las series de 7 días de respaldo usan intervalos horarios aproximados.
- Los 12 mints de xStocks del catálogo y sus decimales proceden de activos verificados de Jupiter. El precio se obtiene por ID de CoinGecko. Las respuestas de precios no cambian mints. Revisá el catálogo y la procedencia antes de ampliar pares.
- Se consulta Solana por `EXPO_PUBLIC_RPC_URL` o por PublicNode. Se leen el SOL nativo y las cuentas asociadas estándar de USDC, USDT y xStocks del catálogo en grupos de hasta diez. No se incluyen otras cuentas, posiciones LP, staking ni historial del teléfono. La extensión usa Wallet Standard y solo autoriza la lectura de su dirección. También se admite una dirección pública pegada por el usuario. El nodo RPC recibe los datos de la consulta.
- La cotización es informativa. La firma se realiza fuera de LIQENTO web en el sitio de Jupiter. Se abre el par y el usuario vuelve a ingresar y verificar el importe. No se importan claves ni se construyen transacciones desde esta interfaz.
- El simulador usa la lectura confirmada de Orca durante dos minutos o un precio manual explícito. No abre posiciones ni incluye fees. Los favoritos y escenarios se guardan en el navegador. Guardian compara el rango guardado con el precio de referencia al abrir la cartera.
- Los logos de mercado provienen de CoinGecko y la fuente Inter conserva su licencia en `public/Inter-LICENSE.txt`. Los archivos del sitio son públicos para quien tenga acceso a la página. Nunca incluir claves API, credenciales ni direcciones personales en el paquete.

## Verificación

Desde `app` ejecutá `npm run test:web`, `npm run test:liquidity`, `npx tsc --noEmit` y `npm run build:web`.

Probá buscar NVIDIA, marcar y desmarcar favoritos, invertir SOL/USDC y revisar una cotización sin firmar. En Liquidez, usá un precio manual de 100 y un monto de 10000. Guardá una suba del 40 %, recargá Mi cartera y reabrí el caso. La posición simulada debe contener cerca de 10590,17 USDC y 0 SOL. Comprobá la lectura pública y la desconexión sin usar fondos.
