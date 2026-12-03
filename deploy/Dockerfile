FROM node:22-trixie-slim@sha256:f0960f8dc047f358e3fb428f36ccba21732194fa5f0cac849f401e63e62fb9e6
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends --no-remove \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json tsconfig*.json ./
RUN npm ci --no-audit --no-fund
COPY src/ ./src/
RUN npm run build && npm prune --omit=dev --no-audit --no-fund
ENV NODE_ENV=production
USER 10001:10001
CMD ["node", "dist/production.js"]
