# Runs the k6 suite from a container:
#   docker run --rm --network host -e BASE_URL=http://127.0.0.1:8000 -e ADMIN_KEY=... -v "$PWD/reports:/suite/reports" image smoke ci
FROM grafana/k6:2.4.0
# The base image is Alpine with no shell beyond sh and runs as an unprivileged user; the entrypoint is bash and
# the mounted reports directory belongs to whoever mounted it, so the runner image stays root.
USER root
RUN apk add --no-cache bash
WORKDIR /suite
COPY src ./src
COPY scripts/run.sh ./scripts/run.sh
RUN mkdir -p reports
# k6 runs TypeScript natively; nothing to build. Reports land in /suite/reports (mount it to keep them).
VOLUME ["/suite/reports"]
ENV K6_BIN=k6
ENTRYPOINT ["/suite/scripts/run.sh"]
CMD ["smoke", "ci"]
