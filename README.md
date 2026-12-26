# MediaVault

Gestor personal de **películas, series y libros** con panel de administración, subida de archivos y base de datos SQLite.

## Características

- Catálogo con filtros (películas / series / libros) y búsqueda.
- Panel de administración con inicio de sesión.
- Subida de contenido:
  - **Películas:** archivo `.mp4` + portada.
  - **Series:** múltiples capítulos `.mp4` en una sola subida + portada (y opción de agregar más capítulos después).
  - **Libros:** archivo `.pdf` + portada.
- Reproducción de video en la propia página y visor de PDF integrado.
- Base de datos SQLite para guardar la información y las modificaciones.
- Tema oscuro (negros/grises) con acento cálido.

## Requisitos

- Node.js 18+ (probado con Node 20)
- npm

## Instalación

```bash
npm install
```

## Configuración

1. Copia el archivo de ejemplo y edita tus credenciales:

```bash
cp .env.example .env
```

2. Edita `.env`:

```env
PORT=3000
SESSION_SECRET=un-secreto-largo-y-aleatorio
ADMIN_USER=tu_usuario
ADMIN_PASSWORD=tu_contraseña_segura
```

> **Importante:** el archivo `.env` está en `.gitignore` y **no se sube** al repositorio. Nunca publiques tus credenciales.

## Uso

```bash
npm start
```

Abre: [http://localhost:3000](http://localhost:3000)

- Pulsa **Admin** para iniciar sesión y poder agregar/eliminar contenido.
- El botón **Agregar** aparece solo cuando estás autenticado como admin.

## Estructura

```
media-manager/
├── server.js          # Backend (Express + SQLite + subidas)
├── public/            # Frontend (HTML/CSS/JS)
├── data/              # Base de datos SQLite (se crea sola, no se sube a git)
├── uploads/           # Archivos subidos (no se suben a git)
│   ├── covers/
│   └── files/
├── .env.example       # Plantilla de configuración (sin secretos)
└── .env               # Tu configuración real (ignorada por git)
```

## Notas

- Límite de subida por archivo: **2 GB** (ajustable en `server.js`).
- Los archivos subidos y la base de datos se guardan localmente en `uploads/` y `data/`.
- Para uso personal/local. Si lo expones a internet, ponlo detrás de HTTPS y un proxy (Nginx/Caddy) y usa credenciales fuertes.
