FROM node:22-slim
ARG ADAPTER_VERSION
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates git ripgrep && rm -rf /var/lib/apt/lists/*
RUN test -n "$ADAPTER_VERSION" && npm install --global @agentclientprotocol/codex-acp@${ADAPTER_VERSION} && npm cache clean --force
RUN mkdir --mode=1777 /home/agent
USER node
ENTRYPOINT ["codex-acp"]
