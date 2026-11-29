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

  await expect(page).toHaveURL(/\/es\/account\?club=created$/);
  const clubRow = page.getByRole("listitem").filter({ hasText: clubName });
  await expect(clubRow).toContainText("Propietario");
  await expect(clubRow).toContainText("Pendiente");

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

  // Cerrar sesión
  await page.goto("/es/account");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/es$/);
  await expect(page.getByRole("link", { name: "Entrar" })).toBeVisible();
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
