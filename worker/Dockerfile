# ShramSakshi Worker — Cloudflare Worker via Wrangler dev (local D1)
# Runs entirely locally — no Cloudflare account or login required.
# API keys are OPTIONAL; features that need them return a "key not set" message.
FROM node:22-slim

# workerd requires system CA certificates
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

# Install wrangler globally (the only runtime dependency we need)
RUN npm install -g wrangler@latest

WORKDIR /app

# Copy source files (no local npm install needed — wrangler bundles at runtime)
COPY src/        ./src/
COPY wrangler.toml ./
COPY migrations/ ./migrations/

EXPOSE 8787

# Run local D1 migration then start dev server bound to all interfaces
CMD ["sh", "-c", \
  "wrangler d1 execute shramsakshi-ledger --local --file=./migrations/0001_init.sql 2>/dev/null || true && \
   wrangler dev src/index.ts --local --port 8787 --ip 0.0.0.0"]
