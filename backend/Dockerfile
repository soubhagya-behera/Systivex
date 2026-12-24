# Systivex control plane — local-dev container image (D51).
# Build context is ./backend. The live application.properties and target/
# are excluded via .dockerignore; all runtime configuration arrives via
# environment variables from the root docker-compose.yml.
#
# NOTE: the control-plane backend has NO LoopbackBindingConfiguration
# (only the sample target-services do), so binding 0.0.0.0 here is safe:
# it applies only inside the container network and Compose publishes the
# port exclusively on the host loopback interface (127.0.0.1).

FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /app
COPY pom.xml ./
COPY .mvn/ .mvn/
COPY mvnw mvnw.cmd ./
RUN chmod +x mvnw
COPY src/ src/
# Parity: the machine-local application.properties is docker-ignored, so
# seed the packaged JAR from the tracked safe template instead. This keeps
# every documented default (Hibernate validate, Flyway, Actuator exposure,
# systivex.local.enabled=false, ${SYSTIVEX_*} placeholders); Compose env
# vars then override per-container values (datasource, server bind/port,
# JWT issuer/JWKS) by relaxed binding.
RUN cp src/main/resources/application.example.properties src/main/resources/application.properties
RUN ./mvnw -B -DskipTests package

FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app
RUN addgroup -S systivex && adduser -S systivex -G systivex
COPY --from=build /app/target/*.jar app.jar
USER systivex
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
