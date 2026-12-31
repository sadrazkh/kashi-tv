# The relay for a host that builds a Dockerfile and brings its own https (Harbora, for one).
# It wants RELAY_KEY, 12 characters or more. No UDP comes with it: see render.yaml for what that means.
FROM node:22-alpine
WORKDIR /relay
COPY server.js version ./
COPY web ./web
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "server.js"]
