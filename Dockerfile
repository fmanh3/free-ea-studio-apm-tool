# Stage 1: Build React 19 / Vite 8 Frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit
COPY frontend/ ./
RUN npm run build

# Stage 2: Build TypeScript / Express Backend
FROM node:20-alpine AS backend-builder
WORKDIR /backend
COPY backend/package*.json backend/tsconfig.json ./
RUN npm ci --no-audit
COPY backend/src ./src
RUN npm run build

# Stage 3: Hardened Non-Root Production Runner
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Install deterministic production-only dependencies and clean npm cache
COPY --chown=node:node backend/package*.json ./
RUN npm ci --omit=dev --no-audit && npm cache clean --force

# Copy compiled backend and static frontend bundle with non-root ownership
COPY --chown=node:node --from=backend-builder /backend/dist ./dist
COPY --chown=node:node --from=frontend-builder /frontend/dist ./frontend/dist

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "dist/index.js"]
