# Puesta en marcha de PuntoLab

> Estado (30/11/2026): proyecto Supabase `jchkmlnbwxejpslnwqpw` (Frankfurt) y web en
> https://playnex.tplaynex.workers.dev ya en marcha. Secretos en GitHub:
> `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `CLOUDFLARE_API_TOKEN`.
> Confirmación por email **desactivada** durante las pruebas: volver a activarla
> (Actions → Ajustes de registro → «si») antes de abrir al público.

Guía para el propietario. Solo hay que hacerla una vez.

## 1. Programas en el PC (gratis)

- [Node.js LTS](https://nodejs.org) (versión 22 o superior)
- [Git](https://git-scm.com)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — para la base de datos local
- [VS Code](https://code.visualstudio.com) — editor recomendado

Después, en una terminal:

```bash
corepack enable          # activa pnpm, el gestor de paquetes del proyecto
```

## 2. Descargar el proyecto y arrancarlo

```bash
git clone https://github.com/TPLAYNEX/playnex.git
cd playnex
pnpm install
pnpm db:start            # con Docker Desktop abierto; la primera vez tarda unos minutos
```

Al terminar, `db:start` muestra varias líneas. Copia `apps/web/.env.example` como `apps/web/.env.local` y pega en `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` la clave publicable que aparece en esa salida.

```bash
pnpm dev                 # abre http://localhost:3000
```

Panel de la base de datos local: http://localhost:54323

## 3. Proyecto de Supabase en la nube (cuando toque publicar)

1. En [supabase.com](https://supabase.com), con la cuenta de PuntoLab: **New project**.
   - Nombre: `playnex`
   - Región: **Europa** (por ejemplo, Frankfurt o París) — necesario para el RGPD.
   - Guarda la contraseña de la base de datos en un gestor de contraseñas.
2. Enlazar y subir las migraciones:

```bash
pnpm supabase login
pnpm supabase link --project-ref <REFERENCIA_DEL_PROYECTO>
pnpm supabase db push
```

### Emails en el plan gratuito

El envío de emails que trae Supabase (confirmación de cuenta, recuperar contraseña) tiene límites muy bajos y sirve solo para pruebas. Para abrir al público hace falta un proveedor de email propio (Resend o Brevo tienen planes gratuitos) y, para enviar desde @playnex, un dominio.

En **Authentication → URL Configuration** del proyecto, pon como *Site URL* la dirección de la web publicada y añade `https://TU-WEB/auth/callback` a las *Redirect URLs*.

## 4. Crear tu cuenta de super administrador

1. Regístrate en la web con tu email.
2. En Supabase → **SQL Editor**, ejecuta (cambiando el email):

```sql
insert into public.platform_roles (user_id, role)
select id, 'super_admin' from auth.users where email = 'TU_EMAIL@ejemplo.com';
```

Esta es la única vez que se toca la base de datos a mano: a partir de aquí, los permisos se gestionan desde el panel de administración (fase 9).

## 5. Seguridad de las cuentas

- Activa la verificación en dos pasos en GitHub, Supabase, Cloudflare y el email de PuntoLab.
- Nunca subas archivos `.env.local` ni claves a GitHub (el proyecto ya los ignora).
