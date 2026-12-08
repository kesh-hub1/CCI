
FROM node:22-bookworm-slim

WORKDIR /app

# Copy dependency manifests
COPY package*.json ./

# Install dependencies, including tsx
RUN npm ci --include=dev

# Copy application source
COPY . .

# Production configuration
ENV NODE_ENV=production
ENV CCI_DATA_DIR=/app/data

# Build frontend and prepare database directory
RUN npm run build && mkdir -p /app/data

# Application port
EXPOSE 3002

# Start Express server
CMD ["npm", "start"]
