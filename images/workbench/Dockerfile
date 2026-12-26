# syntax=docker/dockerfile:1

FROM docker:29.10.2-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c AS docker

FROM scratch AS downloads

ADD --checksum=sha256:939a92b5fc83a8ca32a1dc658e17959c5d087f437da40de2b70f59cb015a67bc \
    https://github.com/selkies-project/selkies/releases/download/2.3.1/selkies-2.3.1-x86_64.rpm /selkies.rpm
ADD --checksum=sha256:268cd19d7b7c48dd49b1d3cd3f10a9358c9301625314791b94a8923dbd00306f \
    https://github.com/alex-oleshkevich/wayland-mcp/releases/download/v0.6.0/wayland-mcp-v0.6.0-linux-amd64.tar.gz /wayland-mcp.tar.gz
ADD --checksum=sha256:9dc994017cf6af3c8f73cd9ab06539bc76282561259d6b34af4577e36a08eaec \
    https://github.com/jdx/mise/releases/download/v2026.12.15/mise-v2026.12.15-linux-x64.tar.gz /mise.tar.gz

FROM fedora:45@sha256:a7d72ba2745b100a3351087472e5ee7b2450af7cf331e7673007e3817612839c AS base

# Desktop, desktop sandboxes, browser, emulator libraries, developer tools
# Perl runs the script that connects git to the runner.
RUN --mount=type=bind,from=downloads,source=/selkies.rpm,target=/selkies.rpm \
    dnf install -y --setopt=install_weak_deps=False \
        sudo libcap iptables-nft \
        niri foot fuzzel mako grim slurp wf-recorder wl-clipboard wtype wlr-randr \
        mesa-dri-drivers mesa-libEGL mesa-libGL mesa-libgbm libglvnd \
        dejavu-sans-fonts dejavu-sans-mono-fonts liberation-fonts google-noto-sans-vf-fonts google-noto-color-emoji-fonts \
        sway xorg-x11-server-Xwayland dbus-daemon at-spi2-core glib2 libxkbcommon pipewire-libs \
        chromium xorg-x11-server-Xvfb xauth vulkan-loader xdg-utils \
        pulseaudio-libs libX11-xcb libXcursor libXi libXtst libxkbfile \
        git-core perl-interpreter perl-Socket openssh-clients curl ripgrep jq just gh procps-ng gcc glibc-devel make unzip xz nodejs nodejs-npm \
        /selkies.rpm \
    && dnf clean all \
    && setcap -r /usr/bin/sway

# Not Fedora's packages: their runc is built with libpathrs, which cannot start a container under Sysbox.
COPY --from=docker /usr/local/bin/ /usr/local/bin/
COPY --from=docker /usr/local/libexec/docker/cli-plugins/ /usr/local/libexec/docker/cli-plugins/

RUN --mount=type=bind,from=downloads,target=/downloads \
    tar --no-same-owner -xzf /downloads/wayland-mcp.tar.gz -C /usr/local/bin --strip-components=1 --wildcards '*/wayland-mcp' \
    && tar --no-same-owner -xzf /downloads/mise.tar.gz -C /usr/local/bin --strip-components=2 mise/bin/mise

RUN npm install --global pnpm@12.30.1 && npm cache clean --force

COPY rootfs/ /

# On an Ubuntu host AppArmor stops sudo while Fedora's /etc/shadow has mode 000.
RUN chmod 400 /etc/shadow \
    && groupadd --system docker \
    && useradd --uid 1000 --groups docker agent \
    && chmod 440 /etc/sudoers.d/agent \
    && install -d -o agent -g agent /opt/agents /opt/agents/bin /opt/android

# Agents and the phone live in /opt so they stay out of the home volume.
# brr has no sign-in without a key file: it stays on its default loopback address, never publish it.
# brr is not used through its mise shim, which fails in a repository with an untrusted mise.toml.
ENV ANDROID_HOME=/opt/android \
    ANDROID_AVD_HOME=/opt/android/avd \
    PATH=/home/agent/.local/share/mise/installs/github-alex-oleshkevich-brr/latest:/home/agent/.local/share/mise/shims:/home/agent/.local/share/pnpm/bin:/home/agent/.local/bin:/opt/agents/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/opt/android/platform-tools:/opt/android/emulator:/opt/android/cmdline-tools/latest/bin \
    XDG_RUNTIME_DIR=/tmp/runtime \
    LIBGL_ALWAYS_SOFTWARE=1 \
    DISABLE_AUTOUPDATER=1

USER agent

# In the home volume, so that an agent can update it without sudo and keeps the update.
RUN mise use --global github:alex-oleshkevich/brr@latest \
    && /usr/local/lib/workbench/brr-setup \
    && rm -rf ~/.cache

FROM base AS android

ARG ANDROID_LICENSES

RUN [ "$ANDROID_LICENSES" != accept ] || setup-android --accept-licenses

FROM android

ARG AGENTS="claude codex"

RUN for agent in $AGENTS; do "setup-$agent" || exit 1; done && rm -rf ~/.cache "$XDG_RUNTIME_DIR"

ENV MUSE_NO_AUTO_UPDATE=1

COPY instructions.md /etc/claude-code/CLAUDE.md

# Under Sysbox the runner starts the entrypoint as root, which then becomes agent.
USER root
RUN tar -cf /opt/agent-home.tar -C /home/agent . \
    && rm -rf /home/agent && install -d -m 1777 /home/agent

ENTRYPOINT ["workbench"]
