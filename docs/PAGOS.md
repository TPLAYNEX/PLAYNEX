# Pagos online — cómo activarlos (fase 5)

Ahora mismo **los pagos online están apagados**: los jugadores pagan en el club. Todo lo necesario está preparado y probado para activarlo cuando tengas cuenta de Stripe.

## Qué está hecho

| Pieza | Dónde | Estado |
|---|---|---|
| Interruptor general | tabla `platform_settings`, clave `payments` → `enabled: false` | Apagado |
| Comisión de PuntoLab | mismo sitio: `fee_bps` (100 = 1 %) y `fee_fixed_cents` | 0 € |
| Cuenta de cobro de cada club (Stripe Connect) | `organizations.stripe_account_id` (solo la escribe el servidor) | — |
| Registro de cobros y devoluciones | tabla `payments` (nadie la escribe desde la web) | Vacía |
| Cálculos (comisión, devoluciones, reparto entre 4) | `packages/core/src/payments` | Probado |
| Conexión con Stripe sin librerías | `apps/web/lib/payments/stripe.ts` | Sin claves |
| Receptor de avisos firmados de Stripe | `/api/payments/webhook` | Responde 503 |
| Tarjeta «Pagos online» en Ajustes del club | panel del club | Muestra «todavía no activos» |

## Para activarlo (cuando quieras)

1. **Crea la cuenta de Stripe** (gratis; cobran comisión por pago) a nombre del titular de PuntoLab y activa **Connect** (tipo de cuenta *Express*).
2. En Stripe → Desarrolladores → Claves de API, copia la **clave secreta**. Empieza siempre en **modo de prueba** (`sk_test_…`).
3. En Stripe → Desarrolladores → Webhooks, añade el destino `https://TU-DOMINIO/api/payments/webhook` con los eventos `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_failed` y `charge.refunded`. Copia el **secreto de firma** (`whsec_…`).
4. Guarda como secretos de Cloudflare (nunca en el chat ni en el código): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Ajustes → Claves de API → clave secreta). Te guiaré paso a paso.
5. Un super_admin activa el interruptor general (`enabled: true`) y fija la comisión.
6. Cada club entra en **Ajustes → Pagos online → Conectar con Stripe**, completa sus datos en Stripe y pulsa **Activar cobro online**.
7. Prueba en modo de prueba una reserva, una cancelación con devolución y un aviso de Stripe. Cuando todo vaya bien, cambia a las claves reales (`sk_live_…`).

> Antes del paso 7 falta conectar el botón «Pagar ahora» de la confirmación de reserva con `createCheckoutSession` (está escrito, pero sin enlazar, para no ofrecer un pago que todavía no puede cobrarse).
