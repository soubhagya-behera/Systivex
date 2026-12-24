# Systivex operator console — local-dev container image (D51).
# Build context is ./frontend. node_modules/, dist/, and .env.local are
# excluded via .dockerignore.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# OIDC settings for the PR 2B live-login implementation (D51 §A(3)).
# Accepted at build time so the same image build works before and after
# the frontend consumes them; empty values are harmless placeholders.
ARG VITE_OIDC_ISSUER=""
ARG VITE_OIDC_CLIENT_ID=""
ENV VITE_OIDC_ISSUER=$VITE_OIDC_ISSUER
ENV VITE_OIDC_CLIENT_ID=$VITE_OIDC_CLIENT_ID
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
