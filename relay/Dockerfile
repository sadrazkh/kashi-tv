# The relay for a host that builds a Dockerfile and brings its own https (Harbora, for one).
# It wants RELAY_KEY, 12 characters or more. No UDP comes with it: see render.yaml for what that means.
# For customers (/panel/) the host mounts a persistent volume at /data. No VOLUME stands here: one without a name would look like it, and be gone
# with the next version.
FROM node:22-alpine
WORKDIR /relay
COPY server.js customers.js version ./
COPY panel ./panel
COPY web ./web
RUN mkdir /data && chown node:node /data
ENV PORT=8080 DATA=/data
EXPOSE 8080
USER node
CMD ["node", "server.js"]
