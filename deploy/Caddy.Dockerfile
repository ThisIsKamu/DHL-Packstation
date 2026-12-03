FROM golang:1.27.4-alpine@sha256:70bd7ddea8b6cbe5d6943cde279d6b67feb10cc924fb9100d1d8757c1575b280 AS builder
WORKDIR /build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
# Update the standard library and vulnerable modules linked into the upstream binary.
RUN go mod init packstation.invalid/caddy-build \
    && go get github.com/caddyserver/caddy/v2/cmd/caddy@v2.11.9 \
        github.com/klauspost/compress@v1.20.2 \
        golang.org/x/net@v0.62.0 golang.org/x/crypto@v0.59.0 \
        go.opentelemetry.io/otel@v1.47.0 go.opentelemetry.io/otel/sdk@v1.47.0 \
        go.opentelemetry.io/otel/sdk/log@v1.47.0 \
    && go build -trimpath -o /go/bin/caddy github.com/caddyserver/caddy/v2/cmd/caddy

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
RUN apk upgrade --no-cache
COPY --from=builder /go/bin/caddy /usr/bin/caddy
