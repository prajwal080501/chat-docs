# Build context: repository root (npm workspaces share one lockfile).
FROM node:22-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/web --include-workspace-root=false

COPY apps/web apps/web
WORKDIR /app/apps/web
# Rewrites (/api/* -> Express) are resolved at build time.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN npx next build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
