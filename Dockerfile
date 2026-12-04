# Start from a small Linux that already has Node.js
FROM node:26-alpine
WORKDIR /app

# Install exactly the libraries from pnpm-lock.yaml
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@12 && pnpm install --frozen-lockfile

# Add our files and build the app
COPY . .
RUN pnpm build

# What runs when the container starts
CMD ["pnpm", "start"]
