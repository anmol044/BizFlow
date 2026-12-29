FROM node:26-bookworm AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
RUN VITE_API_URL="" npm run build

FROM node:26-bookworm AS api
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci
COPY backend/prisma ./prisma
COPY backend/prisma.config.ts backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run generate && npm run build

FROM node:26-bookworm
WORKDIR /app
COPY --from=api /app/node_modules ./node_modules
COPY --from=api /app/dist ./dist
COPY --from=api /app/prisma ./prisma
COPY --from=api /app/prisma.config.ts /app/package.json ./
COPY --from=ui /ui/dist ./public
ENV NODE_ENV=production BIZFLOW_WEB=1 PORT=10000
USER node
EXPOSE 10000
CMD ["sh","-c","npm run migrate && exec node dist/server.js"]
