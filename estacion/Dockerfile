FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git iproute2 procps util-linux libatomic1 openssh-client less ripgrep \
 && rm -rf /var/lib/apt/lists/* && (userdel -r ubuntu || true) && useradd -m -u 1000 -s /bin/bash paseo
COPY node /usr/bin/node
COPY npm /usr/lib/node_modules/npm
COPY gh /usr/bin/gh
COPY claude /usr/local/bin/claude
COPY paseo-cli /opt/paseo-cli
RUN ln -s /opt/paseo-cli/bin/paseo /usr/local/bin/paseo \
 && ln -s /usr/lib/node_modules/npm/bin/npm-cli.js /usr/bin/npm && ln -s /usr/lib/node_modules/npm/bin/npx-cli.js /usr/bin/npx \
 && node --version && npm --version && claude --version && gh --version | head -1
COPY station-init /sbin/station-init
COPY start.sh /home/paseo/start.sh
COPY fetch-credentials.mjs /opt/estacion/fetch-credentials.mjs
RUN chmod 755 /sbin/station-init /home/paseo/start.sh && chown paseo:paseo /home/paseo/start.sh
