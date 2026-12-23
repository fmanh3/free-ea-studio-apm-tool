# Stage 1: Build Shared Metamodel & Compiled Backend DB Operator (/backend/dist/db)
FROM node:20-alpine AS backend-builder
WORKDIR /backend
COPY shared /shared
COPY backend/package*.json backend/tsconfig.json ./
RUN npm ci --no-audit
COPY backend/src ./src
RUN rm -f /shared/tsconfig.tsbuildinfo && npm run build

# Stage 2: Build Fleet Control Plane & Static Admin/Broker Assets
FROM node:20-alpine AS control-builder
WORKDIR /fleet-control
COPY fleet-control/package*.json fleet-control/tsconfig.json ./
RUN npm ci --no-audit
COPY fleet-control/src ./src
COPY fleet-control/public ./public
RUN npm run build

# Stage 3: Hardened Non-Root Production Runner
FROM node:20-alpine AS runner
WORKDIR /fleet-control

ENV NODE_ENV=production
ENV PORT=8090

# Apply latest Alpine security patches in base image
RUN apk --no-cache upgrade

# Install deterministic production-only dependencies, then strip build/package-manager tooling from runtime
COPY --chown=node:node backend/package*.json /backend/
COPY --chown=node:node fleet-control/package*.json /fleet-control/
RUN npm --prefix /backend ci --omit=dev --no-audit \
  && npm --prefix /fleet-control ci --omit=dev --no-audit \
  && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn* /root/.npm /tmp/*

# Copy compiled shared metamodel, backend DB runtime, and fleet-control bundle with non-root ownership
COPY --chown=node:node --from=backend-builder /shared/package.json /shared/package.json
COPY --chown=node:node --from=backend-builder /shared/dist /shared/dist
COPY --chown=node:node --from=backend-builder /backend/dist /backend/dist
COPY --chown=node:node --from=control-builder /fleet-control/dist /fleet-control/dist

USER node
EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8090/livez').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "dist/server.js"]
