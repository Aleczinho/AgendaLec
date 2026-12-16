FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# O motor de consultas do Prisma precisa do OpenSSL no Alpine.
RUN apk add --no-cache openssl postgresql-client

COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Migrations são executadas em etapa separada, com uma role dedicada.
COPY server/prisma ./prisma
RUN ./node_modules/.bin/prisma generate

COPY server/src ./src
COPY server/scripts ./scripts

USER node
EXPOSE 3001
CMD ["node", "src/index.js"]
