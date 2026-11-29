FROM nginx:1.27-alpine

# openssl sert à fabriquer le certificat HTTPS au premier démarrage
RUN apk add --no-cache openssl

# Notre configuration remplace celle fournie par défaut
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Script lancé automatiquement par l'image Nginx avant le démarrage
COPY 10-certificat.sh /docker-entrypoint.d/10-certificat.sh
RUN chmod +x /docker-entrypoint.d/10-certificat.sh

# Les pages du site (HTML, CSS, JavaScript)
COPY site /usr/share/nginx/html
