# syntax=docker/dockerfile:1

# Debian-based (not alpine) so better-sqlite3's prebuilt native binary — built
# against glibc — installs without needing a C++ toolchain in the image.
FROM node:22-bookworm-slim

WORKDIR /app

# Installing deps before copying source means `docker build` only re-runs
# `npm ci` when package.json/package-lock.json actually change, not on
# every code edit — the slow step gets cached.
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY src ./src

RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV DATA_DIR=/app/data
ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/index.js"]
