# 🎄 Amigo Invisible de Navidad

Aplicación web real para organizar un Amigo Invisible: cada persona se anota desde **su propio celular**, el sorteo se hace **en el servidor**, los resultados se guardan en una **base de datos persistente** y cada participante solo puede ver **a quién le toca regalar**.

- **Backend:** Node.js 22.13+ (probado en 24) + Express 5
- **Base de datos:** SQLite (archivo, con `node:sqlite` incluido en Node; sin compilar nada)
- **Frontend:** HTML + CSS + JavaScript sin dependencias ni paso de *build* (fuentes incluidas, sin servicios externos)
- **Sincronización:** consulta liviana cada 4 s (se pausa con la pestaña en segundo plano): funciona igual en Android, iPhone y computadoras

> Para usarla sin tecnicismos: leé [GUIA-ORGANIZADOR.md](GUIA-ORGANIZADOR.md).

---

## 1. Probarla en tu computadora

Requisitos: [Node.js](https://nodejs.org) 22.13 o superior.

```bash
npm install
cp .env.example .env        # en Windows: copy .env.example .env
# editá .env y poné tu contraseña de organizador en ADMIN_PASSWORD
npm start
```

- Página pública: http://localhost:3000
- Panel del organizador: http://localhost:3000/admin
- Pruebas automáticas: `npm test`

Para probar con celulares en la misma red Wi-Fi, abrí `http://IP-DE-TU-PC:3000` desde el celular.

## 2. Publicarla en internet (enlace público)

La app necesita un servidor que **no se apague** y un **disco persistente** para la base de datos. Los planes 100 % gratuitos sin disco **borran los datos** al reiniciar, por eso no se recomiendan.

### Opción A — Render (la más simple, ~US$7/mes; podés darla de baja después del evento)

1. Subí esta carpeta a un repositorio de GitHub (privado o público; el archivo `.env` y la base **no** se suben, están en `.gitignore`).
2. Entrá a <https://render.com> → **New +** → **Blueprint** → elegí tu repositorio.
3. Render lee `render.yaml`, crea el servicio y un disco de 1 GB. Cuando te pida **`ADMIN_PASSWORD`**, escribí la contraseña del organizador (mínimo 8 caracteres).
4. Esperá ~3 minutos. Render te da un enlace del estilo `https://amigo-invisible-xxxx.onrender.com`. **Ese es el enlace público** para compartir.
5. Entrá a `https://TU-ENLACE/admin` con tu contraseña.

### Opción B — Fly.io (~US$2–4/mes)

```bash
fly launch --no-deploy --copy-config      # elegí un nombre de app único
fly volumes create amigo_data --size 1 --region eze
fly secrets set ADMIN_PASSWORD="tu-contraseña-segura"
fly deploy
```

### Opción C — Railway / VPS con Docker

```bash
docker build -t amigo-invisible .
docker run -d --restart=always -p 3000:3000 \
  -e ADMIN_PASSWORD="tu-contraseña-segura" \
  -v amigo_data:/data amigo-invisible
```
Ponelo detrás de HTTPS (Caddy, Nginx, Cloudflare, o el proxy de tu proveedor). En Railway agregá un **Volume** montado en `/data`.

### Variables de entorno

| Variable | Obligatoria | Descripción |
|---|---|---|
| `ADMIN_PASSWORD` | **Sí** | Contraseña del panel del organizador (mín. 8 caracteres). |
| `DB_FILE` | No | Ruta del archivo SQLite. Por defecto `./data/amigo.db` (en Docker: `/data/amigo.db`). |
| `PORT` | No | Puerto (por defecto 3000). |
| `NODE_ENV` | No | `production` en la nube (activa la confianza en el proxy HTTPS). |
| `TRUST_PROXY` | No | Saltos de proxy a confiar (por defecto 1 en producción). |

### Copias de seguridad
Toda la información está en **un solo archivo** (`DB_FILE`). Copialo cuando quieras (con la app detenida, o junto con los archivos `-wal` y `-shm`). En Render podés activar *Disk snapshots*; en Fly, `fly volumes snapshots`.

---

## 3. Cómo se garantiza la privacidad

| Requisito | Cómo se cumple |
|---|---|
| Nadie ve la lista de asignaciones | **No existe ningún endpoint** que devuelva asignaciones completas, ni público ni de administrador. Solo `POST /api/me` devuelve **una** fila: la del dueño del código. |
| Acceso individual | Cada persona recibe un **código privado aleatorio** de 80 bits (`K7QM-2XPA-9RTD-4HWE`), generado con `crypto.randomInt`. En la base solo se guarda su **hash SHA-256**. |
| No se puede cambiar una URL para ver otro resultado | No hay IDs de participantes en las rutas públicas. El código viaja en el **cuerpo** de un `POST` (nunca en la URL ni en los logs) y el enlace privado usa el *fragmento* `/mi#CÓDIGO`, que el navegador **no envía al servidor**. |
| Protección real en el backend | El destinatario sale de una consulta SQL que filtra por el hash del código. Ocultar con CSS/JS no es parte de la seguridad. |
| Fuerza bruta | 2⁸⁰ combinaciones + bloqueo tras 20 intentos fallidos por IP cada 10 minutos. Respuesta idéntica para cualquier código inválido. |
| Panel del organizador | Contraseña por variable de entorno (comparación en tiempo constante), sesión en cookie `HttpOnly` + `SameSite=Strict` + `Secure` (HTTPS), 12 h de duración, 8 intentos de login por 15 min, protección CSRF (encabezado propio + validación de `Origin`). |
| Navegador | Content-Security-Policy estricta (solo scripts propios), `no-store` en la API, `Referrer-Policy: no-referrer`, `noindex` en páginas privadas, nombres siempre insertados como texto (sin XSS). |

**Límites honestos:** quien administra el servidor o la base de datos podría, técnicamente, leer las asignaciones guardadas. El **panel** del organizador nunca las muestra, pero el organizador debe ser una persona de confianza (igual que en un sorteo con papelitos). Si el organizador también participa, puede anotarse desde la página pública como cualquiera, y verá su resultado con su propio código.

El organizador puede generar un nuevo enlace para alguien que lo perdió **solo antes del sorteo**. Después del sorteo no se pueden regenerar códigos (para que nadie pueda “reclamar” el código de otro).

## 4. El algoritmo del sorteo (`server/draw.js`)

1. Se baraja la lista de participantes con **Fisher-Yates** usando `crypto.randomInt` (aleatoriedad criptográfica).
2. Si alguien quedó emparejado consigo mismo, se descarta y se baraja de nuevo (todos los *desarreglos* posibles son igualmente probables).
3. Antes de guardar se **verifica**: la cantidad de asignaciones es exactamente la de participantes, cada uno regala una vez, cada uno recibe una vez, nadie se saca a sí mismo, no hay destinatarios repetidos.
4. Se guarda en una **transacción** atómica. La base además lo impone con restricciones `UNIQUE(giver_id)`, `UNIQUE(receiver_id)` y `CHECK(giver_id <> receiver_id)`.
5. Con menos de 2 participantes el servidor rechaza el sorteo, y no se puede sortear dos veces sin reiniciar.

## 5. Estructura del proyecto

```
server/
  index.js      Arranque (puerto, base de datos, contraseña)
  app.js        Rutas públicas, privadas y del organizador + seguridad
  db.js         Esquema SQLite y consultas (transacciones)
  draw.js       Algoritmo del sorteo y validador
  auth.js       Códigos privados, nombres, sesiones, límites de intentos
public/
  index.html    Página principal (inscripción y lista)
  mi.html       Resultado privado de cada participante
  admin.html    Panel del organizador
  css/ js/ fonts/
tests/          Pruebas automáticas (npm test)
Dockerfile · render.yaml · fly.toml
```

## 6. Pruebas automáticas (`npm test`)

Cubren: sorteos de 2 a 200 personas (sin auto-asignación, sin repetidos, completos), uniformidad, 100 inscripciones simultáneas, nombres duplicados (mayúsculas, tildes, espacios), mínimo 2 participantes, no sortear dos veces, que cada código vea **solo** su asignación, que códigos ajenos/alterados/inventados reciban la misma respuesta genérica, que ningún endpoint filtre asignaciones, protección CSRF y de sesión, límite de intentos, persistencia tras reiniciar el servidor y reinicio con confirmación.
