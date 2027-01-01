# syntax=docker/dockerfile:1

# ---- Build stage ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

# Baked into the client bundle at build time — override for a real deployment
# where the frontend and backend live on different hosts, e.g.:
#   docker build --build-arg VITE_API_BASE=https://api.example.com \
#     -f frontend/Dockerfile frontend
# Left unset, it falls back to http://localhost:5000 (src/lib/api.ts), which
# is exactly right for docker-compose: the browser calls the backend's
# published port directly, it never goes through the frontend container.
ARG VITE_API_BASE=http://localhost:5000
ENV VITE_API_BASE=$VITE_API_BASE
ARG VITE_OSRM_URL=https://router.project-osrm.org/route/v1/driving
ENV VITE_OSRM_URL=$VITE_OSRM_URL
ARG VITE_TILE_URL=https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png
ENV VITE_TILE_URL=$VITE_TILE_URL
ARG VITE_TILE_ATTRIBUTION='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
ENV VITE_TILE_ATTRIBUTION=$VITE_TILE_ATTRIBUTION

RUN npm run build

# ---- Runtime stage ----
FROM node:22-bookworm-slim
WORKDIR /app

# The node-server Nitro preset (see vite.config.ts) traces and inlines its
# own runtime dependencies into dist/server, so the final image needs
# nothing but the build output — no node_modules, no source, no dev deps.
COPY --from=builder /app/dist ./dist
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn*
USER node

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/index.mjs"]
