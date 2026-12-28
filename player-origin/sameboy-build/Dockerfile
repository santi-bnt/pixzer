FROM emscripten/emsdk@sha256:8847dad4171ebc8a53d9ae5cda86a2546ef5b2e68834c14dc1ba2b2962e125cc

ARG RGBDS_REF=556c8a968aebfa5ed20589b514690a5e26e7c0d0
ARG UBUNTU_SNAPSHOT=20261227T000000Z
RUN printf '%s\n' \
      "deb [check-valid-until=no] https://snapshot.ubuntu.com/ubuntu/${UBUNTU_SNAPSHOT}/ jammy main restricted universe multiverse" \
      "deb [check-valid-until=no] https://snapshot.ubuntu.com/ubuntu/${UBUNTU_SNAPSHOT}/ jammy-updates main restricted universe multiverse" \
      "deb [check-valid-until=no] https://snapshot.ubuntu.com/ubuntu/${UBUNTU_SNAPSHOT}/ jammy-security main restricted universe multiverse" \
      > /etc/apt/sources.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      build-essential cmake bison flex libpng-dev pkg-config git ca-certificates bsdextrautils \
    && git clone https://github.com/gbdev/rgbds.git /tmp/rgbds \
    && git -C /tmp/rgbds checkout --detach ${RGBDS_REF} \
    && make -C /tmp/rgbds -j2 \
    && make -C /tmp/rgbds install \
    && rm -rf /tmp/rgbds /var/lib/apt/lists/*

WORKDIR /src
