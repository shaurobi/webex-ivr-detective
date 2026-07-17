# Webex IVR Detective — headless container
#
# Uses the official Playwright image so a compatible Chromium and all of its
# system libraries (WebRTC, audio, fonts) are already present. The image tag
# MUST match the "playwright" version in package.json.
FROM mcr.microsoft.com/playwright:v1.49.0-jammy

WORKDIR /app

# Electron is a devDependency only used by the Electron build; skip downloading
# its ~100 MB binary in the container.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
# Playwright browsers already live in the base image.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Install dependencies first for better layer caching.
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund

# Build the headless host + renderer bundle.
COPY . .
RUN npm run build:headless

ENV MCP_PORT=3282

# Starts the calling engine: Express REST + headless Chromium + Webex SDK.
# The stdio MCP proxy is attached separately (see HEADLESS.md), e.g.:
#   docker exec -i <container> node mcp-server.js
CMD ["node", "dist/headless/host.js"]
