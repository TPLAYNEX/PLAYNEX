// Recibe los errores que ocurren en el navegador y los deja en los registros de Cloudflare,
// para poder ver qué falla en el móvil de un usuario. No guarda datos personales.
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { message?: string; digest?: string; url?: string; stack?: string; ua?: string };
    console.error("[client-error]", JSON.stringify({
      message: String(body.message ?? "").slice(0, 500),
      digest: String(body.digest ?? "").slice(0, 100),
      url: String(body.url ?? "").slice(0, 300),
      stack: String(body.stack ?? "").slice(0, 1500),
      ua: String(body.ua ?? "").slice(0, 200),
    }));
  } catch {
    // cuerpo no válido: se ignora
  }
  return new Response(null, { status: 204 });
}
