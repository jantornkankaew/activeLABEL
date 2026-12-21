# Stage 1: Build activeLABEL Studio frontend (web/dist)
FROM node:24-slim AS builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# Stage 2: Production runtime serving Studio (/), ERP v2 (/erp), and APIs (/api/*)
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4180 \
    SERVE_STUDIO=1 \
    ERP_DB_PATH=/data/erp_v2.sqlite

COPY central-server/ ./central-server/
COPY --from=builder /app/web/dist ./web/dist

RUN mkdir -p /data && rm -rf /app/central-server/data /app/central-server/legacy-v1-archive

EXPOSE 4180
CMD ["node", "central-server/server.mjs"]
