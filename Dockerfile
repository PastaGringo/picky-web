# Multi-stage Dockerfile for Next.js (production)
FROM node:20-alpine AS base

# Enable corepack and pnpm
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

WORKDIR /app

# Install dependencies only when needed
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# Build the app
FROM base AS build
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Ensure Next.js uses the production build
RUN pnpm run build

# Production image, copy all necessary files and run next
FROM node:20-alpine AS runner
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

# Enable corepack and pnpm (for next start script env)
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate

# Create non-root user
RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

# Copy built app
COPY --from=build /app .

# Expose Next.js port
EXPOSE 3000

USER nextjs

CMD ["pnpm", "start"]
