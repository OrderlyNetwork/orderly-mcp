# Multi-stage build for production
FROM node:24-alpine AS builder

WORKDIR /app

# pnpm is pinned in package.json; install the matching major globally.
RUN npm install -g pnpm@12.18.0

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Copy build scripts before installing (needed for prepare script)
COPY scripts/build.js scripts/build.js

# Install dependencies
RUN pnpm install --frozen-lockfile --ignore-scripts

# Copy source code
COPY . .

# Build the project
RUN pnpm build

# Production stage
FROM node:24-alpine AS production

WORKDIR /app

RUN npm install -g pnpm@12.18.0

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Install production dependencies only
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

# Copy built files from builder
COPY --from=builder /app/dist ./dist

# Ensure app dir is owned by node user
RUN chown -R node:node /app

# Expose port
EXPOSE 3000

# Run as non-root user
USER node

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Run HTTP server (stateless mode)
CMD ["node", "dist/http-server.js"]
