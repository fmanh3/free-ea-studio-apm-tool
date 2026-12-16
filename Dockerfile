# Stage 1: Build React 19 / Vite 8 Frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /frontend
COPY shared /shared
COPY frontend/package*.json ./
RUN npm ci --no-audit
COPY frontend/ ./
RUN npm run build

# Stage 2: Build TypeScript / Express Backend
FROM node:20-alpine AS backend-builder
WORKDIR /backend
COPY shared /shared
COPY backend/package*.json backend/tsconfig.json ./
RUN npm ci --no-audit
COPY backend/src ./src
RUN npm run build

# Stage 3: Hardened Non-Root Production Runner
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Apply latest Alpine security patches in base image
RUN apk --no-cache upgrade

# Install deterministic production-only dependencies, then strip build/package-manager tooling from runtime
COPY --chown=node:node backend/package*.json ./
RUN npm ci --omit=dev --no-audit \
  && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* /root/.npm /tmp/*

# Copy compiled shared metamodel, backend, and static frontend bundle with non-root ownership
COPY --chown=node:node --from=backend-builder /shared/package.json /shared/package.json
COPY --chown=node:node --from=backend-builder /shared/dist /shared/dist
COPY --chown=node:node --from=backend-builder /backend/dist ./dist
COPY --chown=node:node --from=frontend-builder /frontend/dist ./frontend/dist

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "dist/index.js"]
