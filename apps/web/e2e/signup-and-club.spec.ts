import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
  await page.getByLabel("Solo torneos locales").check();
  await page.getByLabel("Jugadores de nivel medio").check();
  await page.getByLabel("Alguna vez", { exact: true }).check();
  await page.getByLabel("Sí, otro deporte", { exact: true }).check();
  await page.getByRole("button", { name: "Calcular mi nivel" }).click();

  await expect(page).toHaveURL(/\/es\/account\?level=saved$/);
  await expect(page.getByRole("heading", { name: "Hola, Carla" })).toBeVisible();
  await expect(page.getByTestId("player-level")).toHaveText(/^\d,\d{2}$/);

  // Alta de club
  await page.getByRole("link", { name: "Registrar un club" }).click();
  await expect(page).toHaveURL(/\/es\/clubs\/new$/);
  await page.getByLabel("Nombre del club").fill(clubName);
  await expect(page.getByLabel("Dirección web (opcional)")).toHaveValue(clubSlug);
  await page.getByLabel("Ciudad").fill("Guadix");
  await page.getByLabel("Dirección del club").fill("Av. Medina Olmos 1");
  await page.getByLabel("Teléfono").fill("+34 600 000 000");
  await page.getByLabel("Email de contacto del club").fill(`club-${unique}@test.playnex`);
  await page.getByLabel("Imagen del club (opcional)").setInputFiles({
    name: "club.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
  });
  await page.getByRole("button", { name: "Registrar club" }).click();

  // Panel del club recién creado
  await expect(page).toHaveURL(new RegExp(`/es/club/${clubSlug}\\?created=1$`));
  await expect(page.getByText("Puesta en marcha: 1 de 4")).toBeVisible(); // la sede ya tiene dirección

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
  // Disponibilidad publicada por el club para la Pista 2 (todos los días, 7:00–23:00)
  const avail = page.getByTestId("court-availability");
  await avail.getByText("Pista 2", { exact: true }).click();
  const court2 = avail.locator("li").filter({ has: page.getByText("Pista 2", { exact: true }) }).first();
  for (const day of ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]) await court2.getByLabel(day).check();
  await court2.getByLabel("Desde").fill("07:00");
  await court2.getByLabel("Hasta").fill("23:00");
  await court2.getByRole("button", { name: "Añadir franja" }).click();
  await expect(court2).toContainText("7 franjas");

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
  await page.getByRole("link", { name: "Reservas", exact: true }).first().click(); // la de la cabecera está dentro del desplegable «Jugar»
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/settings$`));
  await page.getByRole("checkbox", { name: "120 min" }).uncheck();
  await page.getByRole("button", { name: "Guardar ajustes" }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();

  // Equipo: tareas del entrenador (aún no hay a quién enviarlas)
  await page.getByRole("link", { name: "Equipo", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/tasks$`));
  await expect(page.getByText(/Aún no hay a quién enviar tareas/)).toBeVisible();

  // Miembros: un email sin cuenta
  await page.getByRole("link", { name: "Miembros" }).click();
  await expect(page).toHaveURL(new RegExp(`/club/${clubSlug}/team$`));
  await expect(page.getByText("Carla R. (tú)")).toBeVisible();
  await page.getByLabel("Email").fill(`nadie-${unique}@test.playnex`);
  await page.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.getByText(/No hay ninguna cuenta de GNOHUB/)).toBeVisible();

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
  await expect(page).toHaveURL(/\/es$/); // al entrar se llega al inicio

  await page.goto("/es/account");
  await page.getByRole("link", { name: "Administración" }).click();
  const row = page.getByTestId(`org-${clubSlug}`);
  await expect(row).toContainText("Pendiente");
  await row.getByRole("button", { name: "Verificar" }).click();
  await expect(row).toContainText("Verificado");

  // Panel de la IA: en las pruebas no hay clave de OpenAI, así que debe decir que NO está conectada
  await page.goto("/es/admin/ai");
  await expect(page.getByTestId("ai-status")).toContainText("No conectado");
  // Instrucciones permanentes: 20.000 y 50.000 caracteres se guardan COMPLETOS y comprobados;
  // por encima de 60.000 no deja guardar (nunca se recorta)
  const vision = page.locator("#ai-vision-instructions");
  const unit = "PROMPT MAESTRO GNOHUB · apartado ñ 🎾\n";
  const textOf = (n: number) => Array.from(unit.repeat(Math.ceil(n / Array.from(unit).length))).slice(0, n).join("");
  for (const n of [20000, 50000]) {
    await vision.fill(textOf(n));
    await expect(page.getByTestId("ai-vision-instructions-count")).toContainText(`${n.toLocaleString("es-ES")} caracteres usados`);
    await page.getByRole("button", { name: "Guardar", exact: true }).last().click();
    await expect(page.getByText("Guardado y comprobado")).toBeVisible();
    await expect(page.getByTestId("instructions-check")).toContainText("idéntico a lo escrito");
    await page.reload();
    await expect(page.getByTestId("ai-vision-instructions-count")).toContainText(`${n.toLocaleString("es-ES")} caracteres usados`);
    expect(await vision.inputValue()).toBe(textOf(n));
  }
  await vision.fill(textOf(60001));
  await expect(page.getByTestId("ai-vision-instructions-count")).toContainText("no se puede guardar");
  await expect(page.getByRole("button", { name: "Guardar", exact: true }).last()).toBeDisabled();
  await page.reload();
  await page.getByLabel("Título", { exact: true }).fill("Bandeja e2e");
  await page.getByLabel("Contenido").fill("Codo alto y golpe de control.");
  await page.getByRole("button", { name: "Añadir", exact: true }).click();
  await expect(page.getByText("Cambios guardados.")).toBeVisible();
  await page.getByRole("link", { name: /Tus conocimientos/ }).click();
  await expect(page.getByTestId("ai-knowledge-list")).toContainText("Bandeja e2e");

  // La página pública del club ya es visible, con su precio y sus pistas
  await page.goto(`/es/clubs/${clubSlug}`);
  await expect(page.getByRole("heading", { name: clubName })).toBeVisible();
  await expect(page.getByTestId("club-image")).toBeVisible();

  // Buscador: al escribir aparecen los resultados relacionados
  await page.getByTestId("search-link").click();
  await page.getByTestId("search-input").fill(clubName);
  await expect(page.getByTestId("search-results")).toContainText(clubName);
  await page.goto(`/es/clubs/${clubSlug}`);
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
  await expect(page).toHaveURL(/\/es$/); // al entrar se llega al inicio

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

/** Jugadores de apoyo para el partido, creados directamente en la base de datos. */
async function createPlayer(admin: SupabaseClient, name: string, level: number) {
  const playerEmail = `${name.toLowerCase()}-${unique}@test.playnex`;
  const { data, error } = await admin.auth.admin.createUser({
    email: playerEmail,
    password,
    email_confirm: true,
    user_metadata: { display_name: name, username: `${name.toLowerCase()}_${unique}` },
  });
  expect(error).toBeNull();
  const { data: sport } = await admin.from("sports").select("id").eq("code", "padel").single();
  const { error: levelError } = await admin
    .from("player_sport_profiles")
    .insert({ user_id: data.user!.id, sport_id: sport!.id, level });
  expect(levelError).toBeNull();
  return { id: data.user!.id, email: playerEmail, username: `${name.toLowerCase()}_${unique}` };
}

/** Cliente con la sesión de un jugador (como si usara la app). */
async function playerClient(playerEmail: string) {
  const client = createClient(process.env.SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false },
  });
  const { error } = await client.auth.signInWithPassword({ email: playerEmail, password });
  expect(error).toBeNull();
  return client;
}

async function login(page: import("@playwright/test").Page, who: string) {
  await page.goto("/es/login");
  await page.getByLabel("Email").fill(who);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/es$/); // al entrar se llega al inicio
}

async function logout(page: import("@playwright/test").Page) {
  await page.goto("/es/account");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/es$/);
}

test("partido abierto: se completa, se anota el resultado y el nivel cambia", async ({ page }) => {
  const admin = adminClient();
  const date = bookingDate();
  const ana = await createPlayer(admin, "Ana", 3);
  const bea = await createPlayer(admin, "Bea", 3);
  const dani = await createPlayer(admin, "Dani", 3);

  // Carla reserva la Pista 2 y la abre como partido
  await login(page, email);
  await page.goto(`/es/clubs/${clubSlug}/book?date=${date}&d=90`);
  await page.getByTestId("court-slots-Pista 2").getByRole("link", { name: /^10:00/ }).click();
  await expect(page).toHaveURL(/\/book\/confirm/);
  await page.getByRole("radio", { name: /Abrir partido/ }).check();
  await page.getByLabel("Nivel mínimo").selectOption("0");
  await page.getByLabel("Nivel máximo").selectOption("7");
  await page.getByRole("button", { name: "Reservar y abrir partido" }).click();
  await expect(page).toHaveURL(/\/es\/matches\/[0-9a-f-]{36}\?created=1$/);
  await expect(page.getByText("¡Partido abierto!")).toBeVisible();
  const matchId = page.url().match(/matches\/([0-9a-f-]{36})/)![1]!;
  await expect(page.getByTestId("team-1")).toContainText("Carla R.");

  // Ana (equipo 1) y Bea (equipo 2) se apuntan desde la app
  for (const [player, team] of [[ana, 1], [bea, 2]] as const) {
    const client = await playerClient(player.email);
    const { error } = await client.rpc("join_match", { p_match_id: matchId, p_team: team });
    expect(error).toBeNull();
  }
  await logout(page);

  // Dani lo encuentra en «Partidos» y completa el equipo 2
  await login(page, dani.email);
  await page.getByTestId("play-menu-button").click();
  await page.getByTestId("play-menu").getByRole("menuitem", { name: "Jugar", exact: true }).click();
  await expect(page).toHaveURL(/\/es\/play$/);
  await page.getByRole("link", { name: "Ver partidos" }).click();
  await expect(page).toHaveURL(/\/es\/matches$/);
  await page.getByTestId(`match-${matchId}`).getByRole("link", { name: /Ver partido/ }).click();
  await page.getByRole("button", { name: "Unirme como jugador 4" }).click();
  await expect(page.getByText("Completo")).toBeVisible();
  await expect(page.getByTestId("team-2")).toContainText("Dani");

  // El partido se juega (lo pasamos al pasado) y Dani anota 3-6 4-6
  const { error: moveError } = await admin
    .from("matches")
    .update({ starts_at: new Date(Date.now() - 2 * 3600000).toISOString(), ends_at: new Date(Date.now() - 1800000).toISOString() })
    .eq("id", matchId);
  expect(moveError).toBeNull();
  await page.reload();
  await page.getByLabel("Set 1, juegos del equipo 1").fill("3");
  await page.getByLabel("Set 1, juegos del equipo 2").fill("6");
  await page.getByLabel("Set 2, juegos del equipo 1").fill("4");
  await page.getByLabel("Set 2, juegos del equipo 2").fill("6");
  await page.getByRole("button", { name: "Enviar resultado" }).click();
  await expect(page.getByTestId("match-result")).toContainText("Anotado por el equipo 2");

  // Ana (equipo rival) lo confirma y los niveles se actualizan
  const anaClient = await playerClient(ana.email);
  const { error: confirmError } = await anaClient.rpc("confirm_match_result", { p_match_id: matchId });
  expect(confirmError).toBeNull();
  await page.reload();
  await expect(page.getByTestId("match-result")).toContainText("Resultado confirmado");
  await expect(page.getByTestId(`level-${dani.id}`)).toContainText("3,00 →");

  // Su ficha: 1 partido, 1 victoria, nivel calculado por encima de 3
  await page.goto(`/es/players/${dani.id}`);
  await expect(page.getByTestId("player-card-played")).toHaveText("1");
  await expect(page.getByTestId("player-card-wins")).toHaveText("1");
  await expect(page.getByText("Calculado con sus partidos")).toBeVisible();
  await logout(page);
});

test("torneo: el club lo crea, las parejas se inscriben y el cuadro avanza con los resultados", async ({ page }) => {
  const admin = adminClient();
  const date = bookingDate();
  const ines = await createPlayer(admin, "Ines", 3);
  const jon = await createPlayer(admin, "Jon", 3);
  const kai = await createPlayer(admin, "Kai", 3);
  const leo = await createPlayer(admin, "Leo", 3);
  const mia = await createPlayer(admin, "Mia", 3);
  const noa = await createPlayer(admin, "Noa", 3);
  const oto = await createPlayer(admin, "Oto", 3);

  // El club crea el torneo, una categoría de eliminatoria directa y lo publica
  await login(page, email);
  await page.goto(`/es/club/${clubSlug}/tournaments`);
  await page.getByLabel("Nombre del torneo").fill("Open GNOHUB");
  await page.getByLabel("Empieza").fill(date);
  await page.getByLabel("Termina").fill(date);
  await page.getByRole("button", { name: "Crear torneo" }).click();
  await expect(page).toHaveURL(new RegExp(`/es/club/${clubSlug}/tournaments/[0-9a-f-]{36}$`));
  const tournamentId = page.url().split("/").pop()!;
  await page.getByLabel("Nombre", { exact: true }).fill("3ª");
  await page.getByLabel("Inscripción por jugador").fill("15");
  await page.getByLabel("Precio de la 2.ª inscripción (opcional)").fill("10");
  await page.getByLabel("Máximo de parejas (opcional)").fill("4");
  await page.getByRole("button", { name: "Añadir categoría" }).click();
  await expect(page.getByTestId("category-3ª")).toBeVisible();
  await expect(page.getByTestId("category-3ª")).toContainText("15,00 € por jugador · 2.ª inscripción: 10,00 € por jugador");
  await expect(page.getByTestId("category-3ª")).toContainText("Formato: se elige al hacer el cuadro");
  await page.getByRole("button", { name: "Publicar y abrir inscripción" }).click();
  await expect(page.getByText("Inscripción abierta").first()).toBeVisible();

  // Carla se inscribe con Inés desde la página pública
  await page.getByTestId("play-menu-button").click();
  await page.getByTestId("play-menu-competitions").click();
  await page.getByTestId("play-menu-competitions-sub").getByRole("menuitem", { name: "Competición", exact: true }).click();
  await page.getByTestId(`tournament-${tournamentId}`).getByRole("link", { name: "Open GNOHUB" }).click();
  await page.getByLabel("Nombre de usuario de tu pareja").fill(`@${ines.username}`);
  await page.getByRole("button", { name: "Inscribirnos" }).click();
  await expect(page.getByText("Estás inscrito: Carla R. / Ines")).toBeVisible();

  // Otras tres parejas se inscriben desde la app
  const { data: cat } = await admin.from("tournament_categories").select("id").eq("tournament_id", tournamentId).single();
  for (const [a, b] of [[jon, kai], [leo, mia], [noa, oto]] as const) {
    const client = await playerClient(a.email);
    const { error } = await client.rpc("register_tournament_team", { p_category_id: cat!.id, p_partner_email: b.email });
    expect(error).toBeNull();
  }

  // Cuadro de 4: semifinales y final, con horario automático
  await page.goto(`/es/club/${clubSlug}/tournaments/${tournamentId}`);
  // El formato se elige ahora: eliminatoria directa (sin grupos)
  await page.getByTestId(`draw-${cat!.id}`).getByLabel("Formato").selectOption("knockout");
  await expect(page.getByTestId(`draw-${cat!.id}`).getByLabel("Parejas por grupo")).toHaveCount(0);
  await page.getByRole("button", { name: "Generar cuadro" }).click();
  await expect(page.getByText("Semifinales")).toBeVisible();
  await expect(page.getByText("Final", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Repartir horarios" }).click();
  await expect(page.getByText("Horarios repartidos.")).toBeVisible();

  const { data: ms } = await admin
    .from("tournament_matches")
    .select("id, round, position")
    .eq("category_id", cat!.id)
    .order("round")
    .order("position");
  const semi1 = page.getByTestId(`tmatch-${ms![0]!.id}`);
  const semi2 = page.getByTestId(`tmatch-${ms![1]!.id}`);
  const final = page.getByTestId(`tmatch-${ms![2]!.id}`);

  const score = async (row: import("@playwright/test").Locator, sets: [number, number][]) => {
    for (const [i, [a, b]] of sets.entries()) {
      await row.getByLabel(`Set ${i + 1}, juegos de la pareja 1`).fill(String(a));
      await row.getByLabel(`Set ${i + 1}, juegos de la pareja 2`).fill(String(b));
    }
    await row.getByRole("button", { name: "Guardar" }).click();
  };
  await score(semi1, [[6, 2], [6, 3]]);
  await expect(semi1).toContainText("6-2 6-3");
  await score(semi2, [[6, 4], [6, 4]]);
  await expect(semi2).toContainText("6-4 6-4");
  await expect(final).not.toContainText("Ganador del partido");
  await score(final, [[7, 6], [6, 7], [6, 3]]);
  await expect(final).toContainText("7-6 6-7 6-3");
  await expect(page.getByText("En juego").first()).toBeVisible();

  // Mis competiciones: la organizo (con su pestaña de gestión) y estoy inscrita
  await page.goto("/es/account/competitions");
  await expect(page.getByTestId("my-organized")).toContainText("Open GNOHUB");
  await expect(page.getByTestId("my-entered")).toContainText("Open GNOHUB");
  await page.getByTestId("my-organized").getByRole("link", { name: "Open GNOHUB" }).first().click();
  await expect(page.getByTestId("tournament-tabs")).toBeVisible();
  await page.getByTestId("tournament-tabs").getByRole("link", { name: "Gestión" }).click();
  await expect(page).toHaveURL(new RegExp(`/es/club/${clubSlug}/tournaments/${tournamentId}$`));
  await logout(page);
});

test("americano con invitados, ranking y estadísticas del club", async ({ page }) => {
  await login(page, email);

  // Carla organiza un americano de 4 con tres invitados sin cuenta
  await page.goto("/es/americanos");
  await page.getByRole("link", { name: "Organizar americano" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Americano de prueba");
  await page.getByLabel("Lugar").fill("Club e2e");
  await page.getByLabel("Jugadores").selectOption("4");
  await page.getByRole("button", { name: "Crear americano" }).click();
  await expect(page).toHaveURL(/\/es\/americanos\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("americano-players")).toContainText("Carla R.");
  for (const guest of ["Ana Inv", "Beto Inv", "Cris Inv"]) {
    await page.getByLabel("Añadir jugador sin cuenta").fill(guest);
    await page.getByRole("button", { name: "Añadir", exact: true }).click();
    await expect(page.getByTestId("americano-players")).toContainText(guest);
  }
  await page.getByRole("button", { name: "Generar rondas" }).click();
  const round1 = page.getByTestId("americano-round-1");
  await expect(round1).toBeVisible();
  await expect(page.getByTestId("americano-round-3")).toBeVisible();
  await round1.getByLabel("Puntos de la pareja 1").fill("15");
  await round1.getByLabel("Puntos de la pareja 2").fill("9");
  await round1.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByTestId("americano-standings").locator("tbody tr").first()).toContainText("15");

  // Ranking (Dani jugó un partido competitivo): por puntos y por nivel, ámbito nacional
  await page.goto("/es/rankings");
  await expect(page.getByTestId("ranking-table")).toContainText("Dani");
  await page.goto("/es/rankings?kind=level&scope=national");
  await expect(page.getByTestId("ranking-table")).toContainText("Dani");
  // Sin localidad en el perfil, el ranking local pide completarla
  await page.goto("/es/rankings?scope=local");
  await expect(page.getByTestId("my-ranking")).toContainText("pon tu localidad");

  // Estadísticas del club
  await page.goto(`/es/club/${clubSlug}`);
  await expect(page.getByTestId("club-stats")).toContainText("Reservas");
  await logout(page);
});

test("administración: métricas, incidencias y suspensión de cuentas", async ({ page }) => {
  const daniEmail = `dani-${unique}@test.playnex`;
  await login(page, email);

  // Carla avisa de un problema con Dani desde su ficha
  const { data: list } = await adminClient().auth.admin.listUsers({ perPage: 1000 });
  const daniId = list.users.find((u) => u.email === daniEmail)!.id;
  await page.goto(`/es/players/${daniId}`);
  await page.getByRole("link", { name: "Avisar de un problema" }).click();
  await page.getByLabel("¿Qué ha pasado?").fill("No se presentó al partido del sábado.");
  await page.getByRole("button", { name: "Enviar aviso" }).click();
  await expect(page.getByText("Aviso enviado.")).toBeVisible();

  // Panel: métricas e incidencia abierta, que se resuelve
  await page.goto("/es/admin");
  await expect(page.getByTestId("admin-metrics")).toContainText("Incidencias abiertas");
  await page.getByRole("link", { name: "Incidencias" }).click();
  const report = page.locator('[data-testid^="report-"]').filter({ hasText: "No se presentó al partido del sábado." });
  await expect(report).toBeVisible();
  await report.getByLabel("Nota de resolución (opcional)").fill("Avisado por email");
  await report.getByRole("button", { name: "Marcar como resuelta" }).click();
  await expect(page.getByText("No hay incidencias aquí.")).toBeVisible();

  // Suspender a Dani: ya no puede apuntarse a nada
  await page.getByRole("link", { name: "Usuarios" }).click();
  await page.getByRole("textbox", { name: "Buscar" }).fill("dani-");
  await page.getByRole("button", { name: "Buscar" }).click();
  const card = page.getByTestId(`user-${daniEmail}`);
  await card.locator("details").evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await card.getByLabel("Motivo (lo verá el usuario)").fill("No se presenta a los partidos");
  await card.getByRole("button", { name: "Suspender cuenta" }).click();
  await expect(card).toContainText("Suspendida");

  const dani = await playerClient(daniEmail);
  const { data: sport } = await adminClient().from("sports").select("id").eq("code", "padel").single();
  const { error: blocked } = await dani.from("americanos").insert({
    sport_id: sport!.id,
    name: "Americano bloqueado",
    starts_at: new Date(Date.now() + 86400000).toISOString(),
    location_name: "Club",
  });
  expect(blocked?.message).toContain("account_suspended");

  await card.locator("details").evaluate((d) => ((d as HTMLDetailsElement).open = true));
  await card.getByRole("button", { name: "Quitar suspensión" }).click();
  await expect(card).not.toContainText("Suspendida");
  await logout(page);
});

test("pagos online: preparados pero apagados", async ({ page }) => {
  const res = await page.request.post("/api/payments/webhook", { data: "{}" });
  expect(res.status()).toBe(503);
  await login(page, email);
  await page.goto(`/es/club/${clubSlug}/settings`);
  await expect(page.getByTestId("online-payments")).toContainText("todavía no están activos");
  await logout(page);
});

test("expansión: más idiomas, selector de idioma y mapa del sitio", async ({ page }) => {
  await page.goto("/pt");
  await expect(page.getByRole("heading", { name: "Reserva, joga e compete." })).toBeVisible();
  await page.goto("/es/clubs");
  await page.getByLabel("Idioma").selectOption("fr");
  await expect(page).toHaveURL(/\/fr\/clubs$/);
  await expect(page.getByRole("heading", { name: "Clubs" })).toBeVisible();
  const sitemap = await page.request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).toContain("/es/clubs/");
});

test("GNOHUB Vision: perfil, analizador y administración de la metodología", async ({ page }) => {
  await login(page, email);
  await page.getByRole("banner").getByRole("link", { name: "Vision" }).click();
  await expect(page).toHaveURL(/\/es\/vision$/);
  await expect(page.getByTestId("vision-last")).toContainText("Todavía no tienes análisis");
  // ¿Qué quieres aprender hoy? (responde con la memoria, sin inventar)
  // Ahora es un chat abierto dentro de la propia página de Vision
  await expect(page.getByTestId("learn-chat")).toContainText("¿Qué quieres aprender hoy?");
  await page.getByLabel("Tu pregunta").fill("¿Cómo hago una bandeja?");
  await page.getByRole("button", { name: "Preguntar" }).click();
  await expect(page.getByTestId("learn-answer").last()).toContainText("Bandeja");
  await page.getByLabel("Tu pregunta").fill("receta de paella valenciana");
  await page.getByRole("button", { name: "Preguntar" }).click();
  await expect(page.getByTestId("learn-answer")).toHaveCount(2);
  await expect(page.getByTestId("learn-answer").last()).toContainText("Todavía no tengo esto en la memoria");
  await page.goto("/es/vision");

  // Perfil Vision
  await page.goto("/es/vision/profile"); // el perfil Vision está en «Mi cuenta»
  await page.getByLabel("Mano dominante").selectOption("left");
  await page.getByLabel("Años jugando al pádel").fill("6");
  await page.getByLabel("Sesiones por semana que puedes entrenar").selectOption("3");
  await page.getByLabel("Mejorar la técnica").check();
  await page.getByRole("button", { name: "Guardar perfil" }).click();
  await expect(page.getByText("Cambios guardados")).toBeVisible();
  // Al lado: evaluación del jugador por familias de golpes
  const evaluation = page.getByTestId("player-evaluation");
  await expect(evaluation).toContainText("Evaluación global");
  await expect(page.getByTestId("evaluation-attack")).toContainText("Ataque");
  await page.getByTestId("evaluation-defense").getByText("Defensa").click();
  await expect(page.getByTestId("evaluation-defense")).toContainText("Doble pared cerrada de revés");

  // Analizador: un único botón «Analiza tu golpe» para adjuntar el vídeo, sin elegir ángulo ni golpe
  await page.goto("/es/vision/new");
  await expect(page.getByText("Analiza tu golpe").first()).toBeVisible();
  await expect(page.getByTestId("take-main")).toBeVisible();
  await expect(page.getByTestId("take-side")).toHaveCount(0);
  await expect(page.getByTestId("take-back")).toHaveCount(0);
  await expect(page.getByLabel("Golpe que vas a analizar")).toHaveCount(0);
  // Selección previa obligatoria: golpe por categorías, derecha/revés y diestro/zurdo
  await expect(page.getByTestId("stroke-setup")).toBeVisible();
  await expect(page.getByTestId("setup-required")).toBeVisible();
  await expect(page.getByTestId("vision-file")).toBeDisabled();
  await page.getByLabel("Golpe y variante").selectOption("12"); // volea cortada de ataque
  await expect(page.getByTestId("setup-side")).toBeVisible();
  await page.getByTestId("setup-side").getByRole("button", { name: "Revés" }).click();
  await page.getByTestId("setup-laterality").getByRole("button", { name: "Zurdo" }).click();
  await expect(page.getByTestId("setup-plan")).toBeVisible();
  await expect(page.getByTestId("setup-diagram")).toBeVisible();
  await expect(page.getByTestId("vision-file")).toBeEnabled();

  // Área entrenador (la cuenta de pruebas es del equipo GNOHUB)
  await page.goto("/es/vision");
  await expect(page.getByTestId("vision-account")).toContainText("Cuenta de entrenador o club");
  await page.getByTestId("vision-coach-area").click();
  await expect(page).toHaveURL(/\/es\/vision\/coach$/);
  await page.getByLabel("Nombre de usuario del jugador").fill("nadie_existe_xyz");
  await page.getByRole("button", { name: "Invitar jugador" }).click();
  await expect(page.getByText("No hay ninguna cuenta de GNOHUB con ese nombre de usuario.")).toBeVisible();
  // La posición biomecánica cuenta o no en la nota del golpe (decide el entrenador)
  await expect(page.getByTestId("coach-settings")).toContainText("Incluir la posición biomecánica en la nota del golpe");
  // Metodología personalizada del entrenador: añadir un paso a la víbora
  const methodology = page.getByTestId("coach-methodology");
  await methodology.getByText("Ataque", { exact: true }).click();
  await methodology.getByText("Víbora", { exact: true }).click();
  const remate = methodology.locator("li").filter({ has: page.getByText("Víbora", { exact: true }) });
  await remate.getByRole("button", { name: "+ Añadir paso" }).click();
  await remate.getByPlaceholder("Título del paso").last().fill("Mirar la pelota hasta el impacto");
  await remate.getByRole("button", { name: "Guardar golpe" }).click();
  await expect(remate.getByText("Cambios guardados")).toBeVisible();
  await expect(remate).toContainText("Personalizado");

  // Mi academia: crear la academia y un entrenamiento por partes
  await page.goto("/es/academy");
  await page.getByLabel("Nombre de la academia").fill(`Academia ${unique}`);
  await page.getByRole("button", { name: "Crear academia" }).click();
  await expect(page.getByTestId("academy-players")).toBeVisible();
  await expect(page.getByTestId("academy-invite")).toBeVisible();
  await page.getByTestId("academy-new-training").click();
  await page.getByLabel("Título del entrenamiento").fill("Lunes · transiciones");
  await page.locator("#ex-kind-0").selectOption("transition");
  await page.locator("#ex-text-0").fill("Salida de pared y subida a la red");
  await expect(page.getByTestId("training-total")).toContainText("10 min");
  await page.getByRole("button", { name: "Guardar y enviar" }).click();
  await expect(page.getByText("Entrenamiento guardado y enviado.")).toBeVisible();
  await expect(page.getByTestId("academy-trainings")).toContainText("Lunes · transiciones");

  // Administración: metodología de partida y biblioteca de ejercicios
  await page.goto("/es/admin/vision");
  await expect(page.getByTestId("vision-methodologies")).toContainText("Borrador inicial v1 (sin validar)");
  await expect(page.getByTestId("vision-exercises")).toContainText("Split-step y salida");
  // Planes de Vision (gratuito 3 golpes / Pro ilimitado)
  await page.getByTestId("vision-plans").getByLabel("Email del jugador").fill("nadie-existe@playnex.test");
  await page.getByTestId("vision-plans").getByRole("button", { name: "Asignar plan" }).click();
  await expect(page.getByTestId("vision-plans")).toContainText("No hay ninguna cuenta de GNOHUB con ese email.");
  // Memoria de metodología y preguntas sin respuesta
  await expect(page.getByTestId("vision-memory")).toContainText("Cómo mejorar la flexión de piernas (defensa)");
  await expect(page.getByTestId("vision-unanswered")).toContainText("receta de paella valenciana");
  // Guías de golpes: se pueden revisar y validar
  const guides = page.getByTestId("vision-guides");
  await expect(guides).toContainText("Bandeja");
  await guides.getByText("Resto", { exact: true }).click();
  await page.locator("#g-resto-status").selectOption("validated");
  await guides.getByRole("button", { name: "Guardar golpe" }).first().click();
  await expect(guides.getByText("Cambios guardados")).toBeVisible();
  const exercises = page.getByTestId("vision-exercises");
  await exercises.getByText("Añadir ejercicio").first().click();
  await exercises.getByLabel("Código").fill(`prueba_${unique.replace(/[^a-z0-9]/gi, "").toLowerCase()}`);
  await exercises.getByLabel("Nombre", { exact: true }).fill("Ejercicio de prueba");
  await exercises.getByLabel("Descripción (cómo se hace)").fill("Descripción de un ejercicio de prueba.");
  await exercises.getByLabel("Indicadores que trabaja").fill("balance");
  await exercises.getByRole("button", { name: "Añadir ejercicio" }).last().click();
  await expect(page.getByTestId("vision-exercises")).toContainText("Ejercicio de prueba");
  await logout(page);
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
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Book, play, compete and ANALYSE.");
  await page.goto("/en/legal/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});

test("laboratorio V3 (fase 1): comprobación gratuita en móvil y evaluación de pago desactivada", async ({ page, request }) => {
  // Sin sesión: la API no responde con datos
  const anon = await request.post("/api/admin/lab/v3-run", { data: { action: "check", analysisId: "00000000-0000-4000-8000-000000000000" } });
  expect(anon.status()).toBe(401);

  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await expect(page.getByRole("heading", { name: "Laboratorio V3 · comprobación (fase 1)" })).toBeVisible();
  await expect(page.getByTestId("v3-paid-off")).toBeVisible();
  // Ningún botón de evaluación de pago
  await expect(page.getByRole("button", { name: /pago|ejecutar|evaluar/i })).toHaveCount(0);
  // En móvil no hay desplazamiento horizontal
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

  // Comprobar un análisis inexistente: respuesta clara, sin gasto
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await page.getByTestId("v3-check-btn").click();
  await expect(page.getByTestId("v3-check-result")).toContainText("No se encuentra ese análisis");

  // La ejecución de pago está desactivada en el servidor, también para super_admin
  const run = await page.request.post("/api/admin/lab/v3-run", { data: { action: "run", confirmed: true, analysisId: "00000000-0000-4000-8000-000000000000", paidExecutionEnabled: true } });
  expect(run.status()).toBe(403);
  expect((await run.json()).error).toBe("paid_disabled");
});

test("laboratorio V3: recortes reales en el navegador con un vídeo SINTÉTICO local (sin subir, sin IA)", async ({ page, request }) => {
  // Sin sesión, la ruta del original no responde
  const anon = await request.post("/api/admin/lab/v3-video", { data: { analysisId: "00000000-0000-4000-8000-000000000000", wantUrl: true } });
  expect(anon.status()).toBe(401);

  // Plan simulado (el análisis no existe en la base local): cajas en px del vídeo sintético 360×640
  const plan = (w: number) => ({
    video: { w, h: 640, duration: 2 },
    impactT: 1,
    fps: 30,
    targets: [
      { role: "antes del impacto", tAbs: 0.967, box: { x: 60, y: 100, w: 240, h: 320 }, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 },
      { role: "impacto", tAbs: 1, box: { x: 60, y: 100, w: 240, h: 320 }, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 },
      { role: "ampliación del impacto", tAbs: 1, box: { x: 150, y: 150, w: 100, h: 100 }, outW: 100, outH: 100, tokens: 255, playerSeenPx: null },
    ],
    missing: [],
    sheetTokens: 0,
    quality: 0.8,
  });
  let videoW = 360;
  const impact30 = `data:image/jpeg;base64,${readFileSync("e2e/fixtures/impacto-30fps.jpg").toString("base64")}`;
  await page.route("**/api/admin/lab/v3-video", (route) => route.fulfill({ json: { plan: plan(videoW), original: { available: false, reason: "no_original" }, url: null, impactUrl: impact30 } }));
  const storage: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/storage/v1/object") && r.method() !== "GET") storage.push(r.url());
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await expect(page.getByTestId("v3-crops")).toBeVisible();

  // Archivo local: se extrae en el navegador a tamaño nativo (sin ampliar) y con su tiempo real
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-360x640.webm");
  await expect(page.getByTestId("v3-crops-summary")).toContainText("de 3 recortes", { timeout: 60_000 });
  await expect(page.getByTestId("v3-crops-no-original")).toBeVisible();
  const crops = page.getByTestId("v3-crop");
  await expect(crops).toHaveCount(3);
  for (let i = 0; i < 3; i++) {
    const c = crops.nth(i);
    expect(await c.getAttribute("data-size")).toBe(await c.getAttribute("data-planned"));
    await expect(c.locator("img")).toBeVisible();
  }
  test.info().annotations.push({ type: "recortes utilizables", description: (await page.getByTestId("v3-crops-summary").textContent()) ?? "" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(storage).toEqual([]);

  // Un vídeo que no corresponde (otras dimensiones) se rechaza
  videoW = 720;
  await page.reload();
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-360x640.webm");
  await expect(page.getByTestId("v3-crops-mismatch")).toContainText("no corresponde");
});

test("laboratorio V3: con un vídeo SINTÉTICO a 24 fps no se repiten fotogramas (caso 0,667/0,700) y la evaluación real está bloqueada", async ({ page }) => {
  // Plan simulado: dos recortes del jugador pedidos a 0,667 y 0,700 s (a 24 fps caen en el mismo fotograma)
  const box = { x: 60, y: 100, w: 240, h: 320 };
  const plan = {
    video: { w: 360, h: 640, duration: 2 },
    impactT: 0.7,
    fps: 30,
    targets: [
      { role: "antes del impacto", tAbs: 0.667, box, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 },
      { role: "impacto", tAbs: 0.7, box, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 },
    ],
    missing: [],
    sheetTokens: 0,
    quality: 0.8,
  };
  const impact24 = `data:image/jpeg;base64,${readFileSync("e2e/fixtures/impacto-24fps.jpg").toString("base64")}`;
  await page.route("**/api/admin/lab/v3-video", (route) => route.fulfill({ json: { plan, original: { available: false, reason: "no_original" }, url: null, impactUrl: impact24 } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-24fps-360x640.webm");
  await expect(page.getByTestId("v3-crops-summary")).toBeVisible({ timeout: 60_000 });

  // Tiempos REALES obtenidos: distintos y en orden (o, si no hay vecino válido, excluido; nunca repetido)
  const times = await page.getByTestId("v3-crop-time").evaluateAll((els) => els.map((e) => e.getAttribute("data-obtained")));
  const usable = await page.getByTestId("v3-crop").evaluateAll((els) => els.map((e) => e.getAttribute("data-usable") === "true"));
  test.info().annotations.push({ type: "24 fps", description: `tiempos ${times.join(", ")} · utilizables ${usable.join(", ")}` });
  const ok = times.filter((t, i) => usable[i] && t).map(Number);
  expect(new Set(ok).size).toBe(ok.length);
  expect([...ok].sort((a, b) => a - b)).toEqual(ok);
  expect(usable[1]).toBe(true);

  // Evaluación real: interruptor del servidor apagado → botón desactivado y la API lo rechaza
  await expect(page.getByTestId("v3-sol-state")).toContainText("desactivado");
  await expect(page.getByTestId("v3-sol-run-btn")).toBeDisabled();
  const run = await page.request.post("/api/admin/lab/v3-sol", { data: { analysisId: "00000000-0000-4000-8000-000000000000", confirmed: true, crops: [] } });
  expect(run.status()).toBe(403);
  expect((await run.json()).error).toBe("paid_disabled");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test("laboratorio V3: vídeo SINTÉTICO a 30 fps con 11 recortes vecinos y saltos rápidos → 11 de 11 con tiempo real, distintos y en orden", async ({ page }) => {
  // Regresión PR #11 en Chrome: avisos de fotograma obsoletos daban «?» y tiempos de búsquedas anteriores
  const box = { x: 60, y: 100, w: 240, h: 320 };
  const times = [0.8, 0.833, 0.867, 0.9, 0.933, 0.967, 1, 1.033, 1.067, 1.1, 1.133];
  const plan = {
    video: { w: 360, h: 640, duration: 2 },
    impactT: 1,
    fps: 30,
    targets: times.map((tAbs, i) => ({ role: `vecino ${i + 1}`, tAbs, box, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 })),
    missing: [],
    sheetTokens: 0,
    quality: 0.8,
  };
  const impact30 = `data:image/jpeg;base64,${readFileSync("e2e/fixtures/impacto-30fps.jpg").toString("base64")}`;
  await page.route("**/api/admin/lab/v3-video", (route) => route.fulfill({ json: { plan, original: { available: false, reason: "no_original" }, url: null, impactUrl: impact30 } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-360x640.webm");
  await expect(page.getByTestId("v3-crops-summary")).toContainText("11 de 11", { timeout: 60_000 });
  const got = (await page.getByTestId("v3-crop-time").evaluateAll((els) => els.map((e) => e.getAttribute("data-obtained")))).map((x) => (x ? Number(x) : null));
  test.info().annotations.push({ type: "30 fps vecinos", description: got.join(", ") });
  expect(got.every((x) => x !== null)).toBe(true);
  const ok = got as number[];
  expect(new Set(ok).size).toBe(11);
  expect([...ok].sort((a, b) => a - b)).toEqual(ok);
  // Tiempo transcurrido visible al terminar
  await expect(page.getByTestId("v3-crops-elapsed")).toContainText("Extracción:");
});

test("laboratorio V3: historial y saldo de solo lectura (sin IA ni cambios)", async ({ page, request }) => {
  const anon = await request.get("/api/admin/lab/v3-history?analysisId=00000000-0000-4000-8000-000000000000");
  expect(anon.status()).toBe(401);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");
  await page.getByTestId("v3-history-btn").click();
  await expect(page.getByTestId("v3-history-balance")).toContainText("quedan");
  await expect(page.getByTestId("v3-history-data")).toContainText("Ninguna prueba registrada");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});


test("laboratorio V3: vídeo local que no coincide con la imagen del impacto → bloqueado; cancelar y reintentar sin esperas infinitas", async ({ page }) => {
  const box = { x: 60, y: 100, w: 240, h: 320 };
  const plan = { video: { w: 360, h: 640, duration: 2 }, impactT: 1, fps: 30, targets: [{ role: "impacto", tAbs: 1, box, outW: 240, outH: 320, tokens: 255, playerSeenPx: 250 }], missing: [], sheetTokens: 0, quality: 0.8 };
  let impact = `data:image/jpeg;base64,${readFileSync("e2e/fixtures/impacto-otro.jpg").toString("base64")}`;
  let delayMs = 0;
  await page.route("**/api/admin/lab/v3-video", async (route) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ json: { plan, original: { available: false, reason: "no_original" }, url: null, impactUrl: impact } }).catch(() => {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, email);
  await page.goto("/es/admin/vision/v3");
  await page.locator("#v3-analysis").fill("00000000-0000-4000-8000-000000000000");

  // Mismas dimensiones y duración, pero la imagen del impacto es de otra escena → no corresponde
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-360x640.webm");
  await expect(page.getByTestId("v3-crops-mismatch")).toContainText("no coincide con la imagen del impacto", { timeout: 60_000 });
  await expect(page.getByTestId("v3-crop")).toHaveCount(0);

  // Cancelar mientras prepara: vuelve enseguida, sin quedarse «Extrayendo…», y ofrece reintentar
  delayMs = 5000;
  await page.getByTestId("v3-crops-file").setInputFiles("e2e/fixtures/sintetico-360x640.webm");
  await page.getByTestId("v3-crops-cancel").click();
  await expect(page.getByTestId("v3-crops-error")).toContainText("Cancelado", { timeout: 5000 });
  await expect(page.getByTestId("v3-crops-stored")).toBeEnabled();

  // Reintentar con la imagen correcta: ahora sí corresponde y extrae
  delayMs = 0;
  impact = `data:image/jpeg;base64,${readFileSync("e2e/fixtures/impacto-30fps.jpg").toString("base64")}`;
  await page.getByTestId("v3-crops-retry").click();
  await expect(page.getByTestId("v3-crops-match")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("v3-crops-summary")).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
