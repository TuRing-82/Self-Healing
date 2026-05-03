# Production Dockerfile for the Microservice Simulator
FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache libc6-compat

# Install dependencies
COPY package*.json ./
RUN npm ci

# Copy source code
COPY . .

# Build frontend assets
RUN npm run build

RUN npm prune --omit=dev

# Expose the application port
EXPOSE 3000

# Start the server
CMD ["node", "server.js"]
