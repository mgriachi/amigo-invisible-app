import { createApp } from './app.js';
import { openStore } from './db.js';

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
const DB_FILE = process.env.DB_FILE ?? './data/amigo.db';
const adminPassword = process.env.ADMIN_PASSWORD || 'amigo1';
const isProd = process.env.NODE_ENV === 'production';

if (!adminPassword || adminPassword.length < 4) {
  console.error(
    '\n⚠️  Falta la contraseña del organizador.\n' +
      '   Definí la variable ADMIN_PASSWORD (mínimo 4 caracteres).\n' +
      '   En local: copiá .env.example a .env y editá la contraseña.\n'
  );
  process.exit(1);
}

// Detrás de un proxy (Render, Railway, Fly...) hay que confiar en el primer salto
// para obtener la IP real y saber si la conexión es HTTPS.
const trustProxy = process.env.TRUST_PROXY ?? (isProd ? 1 : false);

const store = openStore(DB_FILE);
const app = createApp({ store, adminPassword, trustProxy: trustProxy === 'false' ? false : trustProxy });

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🎄 Amigo Invisible escuchando en http://localhost:${PORT}`);
  console.log(`   Base de datos: ${DB_FILE}`);
  console.log(`   Panel del organizador: http://localhost:${PORT}/admin`);
});

function shutdown() {
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
