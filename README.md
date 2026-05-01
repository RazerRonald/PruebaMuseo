# 🏗️ DriveVault — Guía de Configuración y Arquitectura

## ¿Qué es DriveVault?

DriveVault es una aplicación web que usa **Google Drive como base de datos**, eliminando la necesidad de un servidor backend tradicional o una base de datos como MySQL. Cada registro se almacena como una carpeta en Drive con sus archivos y metadatos.

---

## 🏛️ Arquitectura del Sistema

```
┌─────────────────────────────────────────────────────────┐
│                    FRONTEND (SPA)                       │
│           HTML + CSS + Vanilla JavaScript               │
│                                                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  │
│  │ Firebase Auth │  │ Drive Service│  │   UI / App   │  │
│  │  (login)      │  │  (CRUD)      │  │  Controller  │  │
│  └──────┬───────┘  └──────┬───────┘  └──────────────┘  │
└─────────┼─────────────────┼─────────────────────────────┘
          │                 │
          ▼                 ▼
   ┌──────────────┐  ┌──────────────────────────────────┐
   │   Firebase   │  │        Google Drive API v3        │
   │  Auth Service│  │                                    │
   │  (gratuito)  │  │  📁 DriveVault_Data/               │
   └──────────────┘  │  ├── 📁 PROJ-001/                  │
                     │  │   ├── _metadata.json             │
                     │  │   ├── foto.jpg                   │
                     │  │   ├── modelo.stl                 │
                     │  │   └── video.mp4                  │
                     │  ├── 📁 PROJ-002/                  │
                     │  │   ├── _metadata.json             │
                     │  │   └── plano.pdf                  │
                     │  └── ...                            │
                     └──────────────────────────────────────┘
```

### Estructura de un registro en Drive

Cada registro crea una carpeta con su ID:

```
📁 PROJ-001/
├── _metadata.json     ← Datos estructurados (nombre, lugar, fecha, etc.)
├── imagen1.jpg        ← Archivos adjuntos
├── modelo3d.stl
└── video_demo.mp4
```

El archivo `_metadata.json` contiene:
```json
{
  "id": "PROJ-001",
  "name": "Puente San Roque",
  "location": "Medellín, Antioquia",
  "date": "2026-05-01",
  "description": "Inspección estructural del puente",
  "customFields": {
    "Ingeniero": "Carlos López",
    "Estado": "En progreso"
  },
  "createdAt": "2026-05-01T15:30:00.000Z",
  "files": [
    { "id": "abc123", "name": "foto_puente.jpg", "mimeType": "image/jpeg", "size": 2048000 },
    { "id": "def456", "name": "modelo.stl", "mimeType": "application/sla", "size": 5120000 }
  ]
}
```

---

## 🔧 Tecnologías Utilizadas

| Componente | Tecnología | ¿Por qué? |
|---|---|---|
| **Frontend** | HTML5 + CSS3 + Vanilla JS | Sin bundler, sin dependencias pesadas, carga instantánea |
| **Autenticación** | Firebase Auth (SDK compat) | Gratuito, soporta email/password y Google OAuth |
| **Almacenamiento** | Google Drive API v3 | 15GB gratis, sube cualquier tipo de archivo, API REST |
| **Hosting** | Cualquier hosting estático | GitHub Pages, Netlify, Vercel, Firebase Hosting, etc. |

**Peso total de la app:** ~50KB (sin contar SDKs externos cargados por CDN)

### ¿Por qué NO Node.js / backend?

- Todo corre en el navegador del administrador
- Firebase Auth maneja la autenticación sin servidor
- Google Drive API se accede directamente desde el cliente
- No hay costos de servidor ni base de datos

---

## 📋 Pasos de Configuración

### PASO 1: Crear proyecto en Firebase

1. Ve a [Firebase Console](https://console.firebase.google.com/)
2. Crea un nuevo proyecto (o usa uno existente)
3. En **Authentication → Sign-in method**:
   - Habilita **Email/Password**
   - Habilita **Google** (opcional, para login con Google)
4. En **Authentication → Users**, crea el usuario administrador:
   - Clic en "Add user"
   - Ingresa el correo y contraseña del admin
5. Ve a **Project Settings** (⚙️) y copia:
   - `apiKey`
   - `authDomain`
   - `projectId`

### PASO 2: Configurar Google Cloud Console

1. Ve a [Google Cloud Console](https://console.cloud.google.com/)
2. Selecciona el mismo proyecto de Firebase
3. **Habilitar API de Google Drive:**
   - Ve a "APIs & Services → Library"
   - Busca "Google Drive API" y habilítala
4. **Crear credenciales OAuth 2.0:**
   - Ve a "APIs & Services → Credentials"
   - Clic en "Create Credentials → OAuth 2.0 Client ID"
   - Tipo: **Web application**
   - Orígenes autorizados: agrega tu dominio (ej: `http://http://127.0.0.1:5500`, `https://tu-app.netlify.app`)
   - Copia el **Client ID**
5. **Crear API Key:**
   - Clic en "Create Credentials → API Key"
   - Restringe la clave:
     - Restricción de API: solo "Google Drive API"
     - Restricción de referrer: tu dominio
   - Copia la **API Key**
6. **Pantalla de consentimiento OAuth:**
   - Ve a "OAuth consent screen"
   - Configura como "External" (o Internal si tienes Workspace)
   - Agrega tu correo como usuario de prueba

### PASO 3: Desplegar la aplicación

#### Opción A: GitHub Pages (gratis)
```bash
# Crea un repo y sube los 4 archivos:
git init
git add index.html styles.css config.js drive-service.js app.js
git commit -m "DriveVault v1.0"
git remote add origin https://github.com/tu-user/drivevault.git
git push -u origin main
# Activa GitHub Pages en Settings → Pages → main branch
```

#### Opción B: Firebase Hosting
```bash
npm install -g firebase-tools   # Solo para deploy, no es Node.js en producción
firebase init hosting
# Selecciona tu proyecto, directorio público: "."
firebase deploy
```

#### Opción C: Netlify (drag & drop)
1. Ve a [Netlify Drop](https://app.netlify.com/drop)
2. Arrastra la carpeta con los 4 archivos
3. Listo, obtienes una URL

#### Opción D: Servidor local para desarrollo
```bash
# Python (ya instalado en la mayoría de sistemas)
python3 -m http.server 5500

# O con cualquier servidor estático ligero
npx serve .
```

### PASO 4: Configurar la app

1. Abre la app en tu navegador
2. Se mostrará el diálogo de configuración inicial
3. Ingresa las credenciales de Firebase y Google Drive
4. Las credenciales se guardan en localStorage (solo en tu navegador)
5. Inicia sesión con el usuario admin creado en Firebase

---

## 📁 Estructura de Archivos

```
drivevault/
├── index.html          ← Página principal (SPA)
├── styles.css          ← Estilos (dark theme, responsive)
├── config.js           ← Gestor de configuración (localStorage)
├── drive-service.js    ← Capa de servicio para Google Drive API
├── app.js              ← Controlador principal de la aplicación
└── README.md           ← Esta guía
```

---

## 🔒 Seguridad

- **Solo el admin puede acceder:** Firebase Auth verifica identidad
- **Google Drive scope limitado:** `drive.file` solo permite acceder a archivos creados por la app
- **Credenciales en localStorage:** Nunca se envían a terceros
- **OAuth 2.0:** Los tokens de Drive expiran automáticamente
- **Sin servidor:** No hay superficie de ataque en backend

### Recomendaciones adicionales:
- Usa contraseñas fuertes para el usuario admin en Firebase
- Restringe las API keys a tu dominio en Google Cloud Console
- Agrega solo los dominios necesarios en los orígenes OAuth
- Si usas Google Workspace, configura la app como "Internal"

---

## 🚀 Funcionalidades

- ✅ Login con email/password o Google (Firebase Auth)
- ✅ Crear registros con campos: ID, Nombre, Lugar, Fecha, Descripción
- ✅ Campos personalizados dinámicos (key-value)
- ✅ Subir archivos: imágenes, videos, STL, PDF, cualquier formato
- ✅ Cada registro = carpeta independiente en Drive
- ✅ Listar todos los registros
- ✅ Buscar por ID, nombre, lugar, fecha
- ✅ Ver detalle de cada registro con sus archivos
- ✅ Eliminar registros (carpeta completa)
- ✅ UI responsive (desktop + mobile)
- ✅ Dark theme profesional
- ✅ Notificaciones toast
- ✅ Diálogos de confirmación

---

## 💡 Escalabilidad y Límites

| Aspecto | Límite |
|---|---|
| Almacenamiento | 15 GB gratis por cuenta de Google |
| Tamaño por archivo | Hasta 5 TB (Drive) — la app limita a 100MB por UX |
| Registros | Sin límite práctico (paginación Drive) |
| Usuarios admin | Se gestionan en Firebase Console |
| Costo | $0 (dentro del tier gratuito de Firebase y Drive) |

Para escalar más:
- **Más storage:** Compra almacenamiento de Google One
- **Múltiples admins:** Agrega usuarios en Firebase Auth
- **Mejor búsqueda:** Indexa metadatos en Firestore (gratuito hasta 1GB)
- **Notificaciones:** Agrega Firebase Cloud Messaging

---

## 🐛 Troubleshooting

**"Error al autorizar Google Drive"**
→ Verifica que el Client ID es correcto y que tu dominio está en los orígenes autorizados de OAuth.

**"popup_closed_by_user"**
→ El usuario cerró la ventana de autorización de Google. Haz clic de nuevo.

**"Access blocked: app not verified"**
→ Agrega tu correo como usuario de prueba en la pantalla de consentimiento OAuth (Google Cloud Console).

**Los archivos no se suben**
→ Verifica que la API de Google Drive está habilitada en Cloud Console y que la API Key tiene acceso a ella.
