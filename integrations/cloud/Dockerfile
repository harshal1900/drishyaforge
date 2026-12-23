FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates git curl zip unzip python3 fonts-liberation \
    libnss3 libatk1.0-0 libatk-bridge2.0-0 libdrm2 libxkbcommon0 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 \
    libasound2 libpango-1.0-0 libcairo2 libatspi2.0-0 libgtk-3-0 \
  && rm -rf /var/lib/apt/lists/*

ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
ENV DRISHYAFORGE_HOME=/workspaces/drishyaforge
ENV DRISHYAFORGE_WORKSPACE=/workspaces/.drishyaforge

RUN useradd -m -s /bin/bash -u 1000 dev \
  && mkdir -p /workspaces/.drishyaforge \
  && chown -R dev:dev /workspaces

USER dev
WORKDIR /workspaces/drishyaforge
CMD ["sleep", "infinity"]
