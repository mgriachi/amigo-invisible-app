FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    DB_FILE=/data/amigo.db

WORKDIR /app

# Solo dependencias de producción (express y helmet; sin módulos nativos)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY public ./public

# Los discos persistentes de la mayoría de los proveedores se montan en /data
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
