# The engine in a Linux container. Build from the repository root:
#   docker build -f integrations/cloud/Dockerfile -t drishyaforge .            engine and MCP add-on from the lockfiles
#   ... --build-arg WITH_BROWSER=1    also Remotion's headless browser, needed before anything can be rendered
#   ... --build-arg WITH_CLAMAV=1     also the ClamAV scanner; signatures are fetched at run time with freshclam
# The devcontainer and Codespaces use only the `base` stage and install into the mounted checkout.
# The base image is pinned by digest. Debian packages come from its live repository, so those are not byte-reproducible.
FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base

ARG WITH_CLAMAV=0
RUN export DEBIAN_FRONTEND=noninteractive \
  && apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git curl zip unzip python3 \
    fonts-liberation fonts-noto-core fonts-noto-cjk \
    libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \
    libasound2 libpango-1.0-0 libcairo2 libatspi2.0-0 libgtk-3-0 \
  && if [ "$WITH_CLAMAV" = 1 ]; then apt-get install -y --no-install-recommends clamav clamav-freshclam; fi \
  && rm -rf /var/lib/apt/lists/*

ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
ENV DRISHYAFORGE_HOME=/workspaces/drishyaforge
ENV DRISHYAFORGE_WORKSPACE=/workspaces/.drishyaforge

# The image's own "node" user (uid 1000) becomes "dev"; nothing runs as root.
RUN usermod --login dev --home /home/dev --move-home node \
  && groupmod --new-name dev node \
  && mkdir -p /workspaces/drishyaforge /workspaces/.drishyaforge /home/dev/.npm \
  && chown -R dev:dev /workspaces /home/dev

USER dev
WORKDIR /workspaces/drishyaforge
CMD ["sleep", "infinity"]

FROM base AS engine
ARG WITH_BROWSER=0
COPY --chown=dev:dev . .
# The MCP add-on goes beside its code here, so that mounting a workspace volume does not hide it.
RUN npm ci --no-audit --no-fund \
  && npm ci --ignore-scripts --no-audit --no-fund --prefix mcp \
  && if [ "$WITH_BROWSER" = 1 ]; then npx remotion browser ensure; fi \
  && node scripts/doctor.mjs
