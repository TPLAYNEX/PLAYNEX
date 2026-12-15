import "server-only";

/**
 * Cliente mínimo de la API de Stripe (sin dependencias: fetch + formulario).
 * DESACTIVADO mientras no existan las variables de entorno (ver docs/PAGOS.md):
 *   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET y SUPABASE_SERVICE_ROLE_KEY,
 *   además de activar los pagos en la base de datos (platform_settings).
 */

const API = "https://api.stripe.com/v1";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Convierte objetos anidados al formato de formulario que usa Stripe (a[b][c]=…). */
export function toForm(data: Record<string, unknown>, prefix = ""): URLSearchParams {
  const out = new URLSearchParams();
  const walk = (value: unknown, key: string) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${key}[${i}]`));
    else if (typeof value === "object") for (const [k, v] of Object.entries(value)) walk(v, key ? `${key}[${k}]` : k);
    else out.append(key, String(value));
  };
  walk(data, prefix);
  return out;
}

async function stripe<T>(path: string, body: Record<string, unknown>, idempotencyKey?: string): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("payments_disabled");
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: toForm(body),
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `stripe_${res.status}`);
  return json;
}

/** Crea la cuenta Connect (Express) de un club. */
export function createConnectedAccount(email: string | null, country: string) {
  return stripe<{ id: string }>("/accounts", {
    type: "express",
    country,
    email: email ?? undefined,
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
  });
}

/** Enlace para que el club termine de dar sus datos en Stripe. */
export function createAccountLink(account: string, refreshUrl: string, returnUrl: string) {
  return stripe<{ url: string }>("/account_links", {
    account,
    refresh_url: refreshUrl,
    return_url: returnUrl,
    type: "account_onboarding",
  });
}

/** Pago con tarjeta en la página de Stripe; el dinero va al club y PuntoLab se queda la comisión. */
export function createCheckoutSession(input: {
  amountCents: number;
  currency: string;
  description: string;
  clubAccount: string;
  platformFeeCents: number;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
  metadata: Record<string, string>;
  idempotencyKey: string;
}) {
  return stripe<{ id: string; url: string }>(
    "/checkout/sessions",
    {
      mode: "payment",
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      customer_email: input.customerEmail,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: input.currency.toLowerCase(),
            unit_amount: input.amountCents,
            product_data: { name: input.description },
          },
        },
      ],
      payment_intent_data: {
        application_fee_amount: input.platformFeeCents || undefined,
        transfer_data: { destination: input.clubAccount },
        metadata: input.metadata,
      },
      metadata: input.metadata,
    },
    input.idempotencyKey,
  );
}

/** Devolución (total o parcial) de un pago. */
export function createRefund(paymentIntent: string, amountCents: number, idempotencyKey: string) {
  return stripe<{ id: string; status: string }>(
    "/refunds",
    { payment_intent: paymentIntent, amount: amountCents, reverse_transfer: true, refund_application_fee: true },
    idempotencyKey,
  );
}
