import { verifyStripeSignature } from "@playnex/core";
import { createClient } from "@supabase/supabase-js";

/**
 * Avisos de Stripe (pago completado, fallido o devuelto).
 * Mientras los pagos estén desactivados responde 503 y no hace nada.
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!secret || !serviceKey || !url) {
    return Response.json({ error: "payments_disabled" }, { status: 503 });
  }

  const payload = await request.text();
  const ok = await verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret);
  if (!ok) return Response.json({ error: "invalid_signature" }, { status: 400 });

  type StripeEvent = {
    type: string;
    data: { object: { id: string; payment_intent?: string; amount?: number; amount_refunded?: number; metadata?: { checkout_id?: string } } };
  };
  const event = JSON.parse(payload) as StripeEvent;
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  const o = event.data.object;

  let result: { error: { message: string } | null } = { error: null };
  switch (event.type) {
    case "checkout.session.completed":
      result = await db.rpc("record_payment_event", { p_checkout_id: o.id, p_payment_id: o.payment_intent ?? null, p_status: "succeeded" });
      break;
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed":
      result = await db.rpc("record_payment_event", { p_checkout_id: o.id, p_payment_id: null, p_status: "failed" });
      break;
    case "charge.refunded": {
      const full = (o.amount_refunded ?? 0) >= (o.amount ?? 0);
      if (o.metadata?.checkout_id) {
        result = await db.rpc("record_payment_event", {
          p_checkout_id: o.metadata.checkout_id,
          p_payment_id: o.payment_intent ?? null,
          p_status: full ? "refunded" : "partially_refunded",
          p_refunded_cents: o.amount_refunded ?? null,
        });
      }
      break;
    }
    default:
      // Otros avisos: se confirman sin hacer nada
      break;
  }
  if (result.error && !result.error.message.includes("payment_not_found")) {
    return Response.json({ error: "db_error" }, { status: 500 });
  }
  return Response.json({ received: true });
}
