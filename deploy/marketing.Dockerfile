FROM ghcr.io/gohugoio/hugo:v0.172.0 AS build
WORKDIR /project
COPY --chown=hugo:hugo . .
RUN hugo build --minify

FROM caddy:2.11-alpine
COPY --from=build /project/public /srv
# The container runs read-only; Caddy writes its autosave config and data under /tmp.
ENV XDG_CONFIG_HOME=/tmp XDG_DATA_HOME=/tmp
USER nobody
CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":8080"]
