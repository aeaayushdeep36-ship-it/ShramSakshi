# Landing page — served by nginx on port 80 (mapped to host 3000)
# Static HTML only — no build step, no secrets required.
FROM nginx:alpine

# Remove default nginx page
RUN rm -rf /usr/share/nginx/html/*

# Copy landing page assets
COPY index.html /usr/share/nginx/html/index.html
COPY icon.png   /usr/share/nginx/html/icon.png

# Copy verifier tool (hash-chain verifier for labour officers)
COPY verify/   /usr/share/nginx/html/verify/

# Custom nginx config — serve SPA cleanly, proxy /api → worker
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
