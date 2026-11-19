FROM nginx:1.27-alpine

# Notre configuration remplace celle fournie par défaut
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Les pages du site (HTML, CSS, JavaScript)
COPY site /usr/share/nginx/html
