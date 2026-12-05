import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/**
 * Recorrido completo de la fase 2:
 * registro → nivel inicial → alta de club → verificación por la
 * administración → cerrar sesión → volver a entrar.
 */

const unique = Date.now().toString(36);
const email = `jugador-${unique}@test.playnex`;
const password = "padel2026";
const clubName = `Club Prueba ${unique}`;
const clubSlug = `club-prueba-${unique}`;

function adminClient() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) throw new Error("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

test.describe.configure({ mode: "serial" });

test("un jugador se registra, calcula su nivel y registra un club", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/es$/);
  await page.getByRole("link", { name: "Crear cuenta de jugador" }).click();

  // Registro con errores: el formulario avisa y no pierde lo escrito
  await page.getByLabel("Nombre", { exact: true }).fill("Carla");
  await page.getByLabel("Apellidos").fill("Ruiz");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("corta");
  await page.getByLabel("Fecha de nacimiento").fill("1995-04-12");
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(page.getByText("Debes aceptar las condiciones de uso.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email);

  // Registro correcto
  await page.getByLabel("Contraseña").fill(password);
  await page.getByLabel("Fecha de nacimiento").fill("1995-04-12");
  await page.getByRole("checkbox", { name: /condiciones de uso/ }).check();
  await page.getByRole("checkbox", { name: /política de privacidad/ }).check();
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  // Cuestionario de nivel
  await expect(page).toHaveURL(/\/es\/account\/level$/);
  await page.getByLabel("Entre 2 y 5 años").check();
  await page.getByLabel("1 o 2 veces por semana").check();
  await page.getByLabel("Torneos sociales o ligas de club").check();
  await page.getByLabel("A veces", { exact: true }).check();
  await page.getByLabel("Básicos", { exact: true }).check();
  await page.getByRole("button", { name: "Calcular mi nivel" }).click();

  await expect(page).toHaveURL(/\/es\/account\?level=saved$/);
  await expect(page.getByRole("heading", { name: "Hola, Carla" })).toBeVisible();
  await expect(page.getByTestId("player-level")).toHaveText(/^\d,\d{2}$/);

  // Alta de club
  await page.getByRole("link", { name: "Registrar un club" }).click();
  await expect(page).toHaveURL(/\/es\/clubs\/new$/);
  await page.getByLabel("Nombre del club").fill(clubName);
  await expect(page.getByLabel("Dirección web")).toHaveValue(clubSlug);
  await page.getByLabel("Ciudad").fill("Guadix");
  await page.getByLabel("Email de contacto del club").fill(`club-${unique}@test.playnex`);
  await page.getByRole("button", { name: "Registrar club" }).click();

  // Panel del club recién creado
  await expect(page).toHaveURL(new RegExp(`/es/club/${clubSlug}\\?created=1$`));
  await expect(page.getByText("Puesta en marcha: 0 de 4")).toBeVisible();

  // Sede
  await page.getByRole("link", { name: "Sede y horario" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/venue$`));
  await page.getByLabel("Dirección").fill("Calle del Pádel 1");
  await page.getByLabel("Código postal").fill("18500");
  await page.getByRole("button", { name: "Guardar sede" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  // Horario sugerido (09:00–23:00 todos los días) y un día de cierre
  await page.getByRole("button", { name: "Guardar horario" }).click();
  await expect(page.getByText("Cambios guardados.").nth(1)).toBeVisible();
  await page.getByLabel("Desde").fill("2026-12-25");
  await page.getByLabel("Hasta").fill("2026-12-25");
  await page.getByLabel("Motivo (opcional)").fill("Navidad");
  await page.getByRole("button", { name: "Añadir cierre" }).click();
  await expect(page.getByText("· Navidad")).toBeVisible();

  // Pistas
  await page.getByRole("link", { name: "Pistas" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/courts$`));
  await expect(page.getByLabel("Nombre")).toHaveValue("Pista 1");
  await page.getByLabel("Panorámica").check();
  await page.getByRole("button", { name: "Añadir pista" }).click();
  await expect(page.getByTestId("court-Pista 1")).toContainText("Panorámica");
  await expect(page.getByLabel("Nombre")).toHaveValue("Pista 2");
  await page.getByRole("button", { name: "Añadir pista" }).click();
  await expect(page.getByTestId("court-Pista 2")).toBeVisible();

  // Precios: tarifa con error y luego correcta
  await page.getByRole("link", { name: "Precios" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/prices$`));
  await page.getByLabel("Nombre").fill("General");
  await page.getByLabel(/Precio por hora/).fill("20");
  await page.getByRole("button", { name: "Añadir tarifa" }).click();
  await expect(page.getByText("Elige al menos un día.")).toBeVisible();
  for (const day of ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]) {
    await page.getByRole("checkbox", { name: day }).check();
  }
  await page.getByRole("button", { name: "Añadir tarifa" }).click();
  await expect(page.getByTestId("price-General")).toContainText("20,00");

  // Ajustes de reserva
  await page.getByRole("link", { name: "Reservas" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/settings$`));
  await page.getByRole("checkbox", { name: "120 min" }).uncheck();
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  // Equipo: un email sin cuenta
  await page.getByRole("link", { name: "Equipo" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/team$`));
  await expect(page.getByText("Carla R. (tú)")).toBeVisible();
  await page.getByLabel("Email").fill(`nadie-${unique}@test.playnex`);
  await page.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.getByText(/No hay ninguna cuenta de PLAYNEX/)).toBeVisible();

  // Resumen completo
  await page.getByRole("link", { name: "Resumen" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}$`));
  await expect(page.getByText("Puesta en marcha: 4 de 4")).toBeVisible();

  // En «Mi cuenta» el club aparece pendiente
  await page.goto("/es/account");
  const clubRow = page.getByRole("listitem").filter({ hasText: clubName });
  await expect(clubRow).toContainText("Propietario");
  await expect(clubRow).toContainText("Pendiente");

  // Mientras está pendiente, su página pública no existe
  await page.goto(`/es/clubs/${clubSlug}`);
  await expect(page.getByRole("heading", { name: "Página no encontrada" })).toBeVisible();

  // Un jugador normal no tiene acceso a la administración
  await expect(page.getByRole("link", { name: "Administración" })).toHaveCount(0);
  await page.goto("/es/admin");
  await expect(page.getByRole("heading", { name: "Página no encontrada" })).toBeVisible();
});

test("la administración verifica el club", async ({ page }) => {
  // Convertimos a Carla en super administradora (como en docs/SETUP.md)
  const admin = adminClient();
  const { data: users } = await admin.auth.admin.listUsers();
  const user = users.users.find((u) => u.email === email);
  expect(user).toBeTruthy();
  const { error } = await admin.from("platform_roles").insert({ user_id: user!.id, role: "super_admin" });
  expect(error).toBeNull();

  await page.goto("/es/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/es\/account$/);

  await page.getByRole("link", { name: "Administración" }).click();
  const row = page.getByTestId(`org-${clubSlug}`);
  await expect(row).toContainText("Pendiente");
  await row.getByRole("button", { name: "Verificar" }).click();
  await expect(row).toContainText("Verificado");

  // La página pública del club ya es visible, con su precio y sus pistas
  await page.goto(`/es/clubs/${clubSlug}`);
  await expect(page.getByRole("heading", { name: clubName })).toBeVisible();
  await expect(page.getByTestId("price-range")).toContainText("20,00");
  await expect(page.getByText("Calle del Pádel 1, 18500 Guadix")).toBeVisible();
  await expect(page.getByText("Pista 1")).toBeVisible();

  // Cerrar sesión
  await page.goto("/es/account");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
});

/** Día de reserva: dentro de 2 días en Madrid (evitando el cierre de Navidad del club). */
function bookingDate(): string {
  const fmt = (offset: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date(Date.now() + offset * 86400000));
  return fmt(2) === "2026-12-25" ? fmt(3) : fmt(2);
}

test("un jugador reserva pista, el club la ve en su agenda y se puede cancelar", async ({ page }) => {
  const date = bookingDate();
  await page.goto("/es/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/es\/account$/);

  // Desde la página pública del club
  await page.goto(`/es/clubs/${clubSlug}`);
  await page.getByRole("link", { name: "Reservar pista" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/es/clubs/${clubSlug}/book`));
  await page.getByTestId(`day-${date}`).click();
  await expect(page).toHaveURL(new RegExp(`date=${date}`));

  // 90 minutos a las 10:00 en la Pista 1: 20 €/h × 1,5 = 30 €
  await page.getByTestId("court-slots-Pista 1").getByRole("link", { name: /^10:00/ }).click();
  await expect(page).toHaveURL(/\/book\/confirm/);
  await expect(page.getByTestId("confirm-price")).toContainText("30,00");
  await page.getByRole("button", { name: "Confirmar reserva" }).click();
  await expect(page).toHaveURL(/\/es\/account\/bookings\?created=1$/);
  await expect(page.getByText("¡Reserva confirmada!")).toBeVisible();
  await expect(page.getByText(`${clubName} · Pista 1`)).toBeVisible();

  // Esa hora y las que se solapan ya no se ofrecen; la otra pista sí
  await page.goto(`/es/clubs/${clubSlug}/book?date=${date}&d=90`);
  const pista1 = page.getByTestId("court-slots-Pista 1");
  await expect(pista1.getByRole("link", { name: /^11:30/ })).toBeVisible();
  await expect(pista1.getByRole("link", { name: /^10:00/ })).toHaveCount(0);
  await expect(pista1.getByRole("link", { name: /^09:00/ })).toHaveCount(0);
  await expect(page.getByTestId("court-slots-Pista 2").getByRole("link", { name: /^10:00/ })).toBeVisible();

  // El club la ve en su agenda y bloquea otra pista para una clase
  await page.goto(`/es/club/${clubSlug}/agenda?date=${date}`);
  await expect(page.getByTestId("agenda-Pista 1")).toContainText("Carla R.");
  await page.getByLabel("Tipo", { exact: true }).selectOption("block");
  await page.getByLabel("Pista", { exact: true }).selectOption({ label: "Pista 2" });
  await page.getByLabel("Hora de inicio").selectOption("12:00");
  await page.getByLabel("Duración", { exact: true }).selectOption("60");
  await page.getByLabel("Nombre del cliente").fill("Clase de iniciación");
  await page.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.getByTestId("agenda-Pista 2")).toContainText("Clase de iniciación");

  // La clase bloquea esa hora para los jugadores
  await page.goto(`/es/clubs/${clubSlug}/book?date=${date}&d=60`);
  await expect(page.getByTestId("court-slots-Pista 2").getByRole("link", { name: /^12:00/ })).toHaveCount(0);

  // Cancelar desde «Mis reservas» libera la hora
  await page.goto("/es/account/bookings");
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByText("Cancelada")).toBeVisible();
  await page.goto(`/es/clubs/${clubSlug}/book?date=${date}&d=90`);
  await expect(page.getByTestId("court-slots-Pista 1").getByRole("link", { name: /^10:00/ })).toBeVisible();

  await page.goto("/es/account");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/es$/);
});

test("las páginas privadas piden iniciar sesión y vuelven después", async ({ page }) => {
  await page.goto("/es/clubs/new");
  await expect(page).toHaveURL(/\/es\/login\?next=%2Fes%2Fclubs%2Fnew$/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/es\/clubs\/new$/);
});

test("contraseña incorrecta y recuperación", async ({ page }) => {
  await page.goto("/es/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("incorrecta1");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Email o contraseña incorrectos.")).toBeVisible();

  await page.getByRole("link", { name: "He olvidado mi contraseña" }).click();
  await expect(page).toHaveURL(/\/es\/forgot-password$/);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Enviar enlace" }).click();
  await expect(page.getByText(/recibirás un enlace/)).toBeVisible();
});

test("la web está en inglés en /en", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Book, play and compete.");
  await page.goto("/en/legal/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});
