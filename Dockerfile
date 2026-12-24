# syntax=docker/dockerfile:1
# Development images for Cirku. Installers are built by GitHub Actions, not from this file.
# Use them through compose.yaml (see "Run it with Docker" in README.md).

# npm packages, shared by both images below
FROM node:24-bookworm-slim AS deps
WORKDIR /cirku
RUN chown node:node /cirku
USER node
COPY --chown=node:node --parents package.json package-lock.json apps/*/package.json packages/*/package.json ./
RUN npm ci

# The UI alone in the browser, with the mock platform
FROM deps AS ui
COPY --chown=node:node . .
RUN sh tools/docker/check-models.sh
EXPOSE 1420
CMD ["npm", "run", "dev", "-w", "@cirku/desktop", "--", "--host", "0.0.0.0"]

# The whole desktop app on a virtual screen, shown in the browser through noVNC
FROM ubuntu:24.04 AS desktop
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl file git pkg-config xz-utils \
    libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev libssl-dev patchelf \
    dbus-x11 fonts-dejavu-core libgl1-mesa-dri novnc openbox websockify x11vnc xdg-utils xvfb \
  && rm -rf /var/lib/apt/lists/*
COPY --from=node:24-bookworm-slim /usr/local/bin /usr/local/bin
COPY --from=node:24-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules

RUN useradd --create-home --shell /bin/bash dev && mkdir /cirku && chown dev:dev /cirku
USER dev
ENV PATH=/home/dev/.cargo/bin:$PATH
RUN curl --proto '=https' --tlsv1.2 -fsSLo /tmp/rustup-init \
    "https://static.rust-lang.org/rustup/dist/$(uname -m)-unknown-linux-gnu/rustup-init" \
  && chmod +x /tmp/rustup-init \
  && /tmp/rustup-init -y --profile minimal \
  && rm /tmp/rustup-init

WORKDIR /cirku
COPY --from=deps --chown=dev:dev /cirku ./
# arduino-cli and the AVR core, so sketches compile in the app
COPY --chown=dev:dev --parents apps/desktop/toolchains.json apps/desktop/scripts apps/desktop/fixtures ./
RUN node apps/desktop/scripts/prefetch-toolchains.mjs

COPY --chown=dev:dev . .
RUN sh tools/docker/check-models.sh \
  && mkdir -p apps/desktop/src-tauri/target /home/dev/.cargo/registry /home/dev/.local/share
EXPOSE 6080
CMD ["dbus-run-session", "--", "bash", "tools/docker/desktop.sh"]
