# MediaVault

Gestor web de **películas, series y libros** (tema oscuro) con panel de administración y base de datos real en la nube (Supabase).  
No usa tu PC como base de datos: los datos y archivos se guardan en Supabase.

## Funciones

- Catálogo con filtros (Películas / Series / Libros) y búsqueda.
- Login de administrador (botón **Entrar**).
- Admin puede:
  - Subir películas (`.mp4`) + portada.
  - Subir series con **varios capítulos `.mp4` a la vez** + portada.
  - Agregar más capítulos a una serie existente.
  - Subir libros (`.pdf`) + portada.
  - Eliminar contenido/capítulos.
  - Editar título, año, género, descripción y portada.
  - **Subida rápida**: arrastrar varios `.mp4` / `.pdf` a la vez.
- Reproducción de video en la página y visor de PDF integrado.
- Todo se guarda en **Supabase** (Postgres + Storage).

## Importante sobre seguridad (léelo)

- La página es estática (GitHub Pages). **No es posible ocultar “la contraseña” dentro del código fuente de una web estática**: si el navegador la usara, cualquiera podría verla.
- La forma segura (y la que usa este proyecto) es: la contraseña **NO está en el código**. El login se valida contra **Supabase Auth**. En el repo solo va la `anon key` pública; la seguridad real la dan las políticas (RLS) y tu usuario/contraseña en Supabase.
- Con la configuración incluida, el **catálogo es público** (cualquiera con el link puede verlo) y **solo el admin autenticado** puede subir/modificar/borrar.

## Configuración (una sola vez)

### 1) Crear proyecto en Supabase
1. Entra a https://supabase.com y crea un proyecto (plan gratuito).
2. Ve a **Project Settings > API** y copia:
   - **Project URL**
   - **anon public key**

### 2) Crear la base de datos y el storage
1. En Supabase, abre **SQL Editor**.
2. Copia y ejecuta el contenido de `supabase.sql` (está en este repo).

Esto crea las tablas (`media`, `episodes`, `files`), las políticas de seguridad (RLS) y los buckets de Storage (`covers`, `media-files`).

### 3) Crear el usuario admin
1. En Supabase ve a **Authentication > Users > Add user**.
2. Crea un usuario con el **email y contraseña que tú elijas**.
3. En `config.js`, pon ese mismo email en `ADMIN_EMAIL`.

> La página permite escribir `admin` como usuario y lo convierte internamente al email configurado en `ADMIN_EMAIL` (para que el login sea más simple). Si prefieres, puedes iniciar sesión escribiendo directamente el email.

### 4) Conectar la web con tu Supabase
Edita `config.js` y pega tus valores:

```js
window.APP_CONFIG = {
  SUPABASE_URL: "https://TU-PROYECTO.supabase.co",
  SUPABASE_ANON_KEY: "TU_ANON_PUBLIC_KEY",
  ADMIN_EMAIL: "admin@mediavault.local"
};
```

## Publicarlo (sin localhost) con GitHub Pages

1. Sube estos archivos al repo (rama `main`).
2. En GitHub: **Settings > Pages**.
3. En "Build and deployment": Source = **Deploy from a branch**.
4. Branch: `main` / folder: `/ (root)` y guarda.
5. Tu web quedará en una URL como:
   `https://<tu-usuario>.github.io/media-vault/`

## Uso

- Abre la web publicada.
- Pulsa **Entrar** (usuario: `admin`, contraseña: la que definiste en Supabase).
- Usa **Agregar** para subir películas, series o libros.
- Para series: selecciona varios `.mp4` a la vez (se ordenan por nombre).

## Notas

- Límite de tamaño de archivos: depende de tu plan/configuración de Supabase Storage (el plan gratuito suele ser suficiente para pruebas; videos grandes pueden requerir plan superior).
- Los archivos y la base de datos quedan en tu proyecto de Supabase, no en tu computadora.

## Videos grandes con Cloudflare R2 (opcional)

Supabase gratis acepta hasta 50 MB por archivo. R2 incluye 10 GB al mes y permite archivos grandes. La base de datos sigue en Supabase.

1. Crea una cuenta en https://dash.cloudflare.com y activa R2.
2. Con Node.js instalado, en la carpeta `cloudflare/`:
   ```
   npx wrangler login
   npx wrangler r2 bucket create mediavault
   npx wrangler deploy
   ```
3. Copia la URL que muestra (`https://mediavault-files.TU-USUARIO.workers.dev`) en `R2_URL` dentro de `config.js`.

## Guardar videos y libros en Google Drive (opcional, sin tarjeta)

1. En https://console.cloud.google.com crea un proyecto y habilita **Google Drive API**.
2. En **Google Auth Platform**, configura la app como **External** y agrega tu correo en **Test users**.
3. En **Clients**, crea un cliente **Web application** con el origen `https://ignaciobelliazziaguilar166-bot.github.io`.
4. Copia el **Client ID** en `GOOGLE_CLIENT_ID` dentro de `config.js`.

Los archivos quedan visibles para quien tenga el enlace.
