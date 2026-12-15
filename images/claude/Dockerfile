FROM node:22-slim
ARG ADAPTER_VERSION
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates git ripgrep && rm -rf /var/lib/apt/lists/*
RUN test -n "$ADAPTER_VERSION" && npm install --global @agentclientprotocol/claude-agent-acp@${ADAPTER_VERSION} && npm cache clean --force
RUN mkdir --mode=1777 /home/agent
ENV DISABLE_AUTOUPDATER=1
USER node
ENTRYPOINT ["claude-agent-acp"]
