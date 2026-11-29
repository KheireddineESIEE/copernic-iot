#!/bin/sh
# Crée un certificat HTTPS "auto-signé" s'il n'existe pas encore.
# Le navigateur affichera un avertissement (certificat non reconnu), c'est normal
# pour un projet sans nom de domaine : la connexion est quand même chiffrée.
set -e
if [ ! -f /etc/nginx/certs/copernic.crt ]; then
    mkdir -p /etc/nginx/certs
    openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
        -keyout /etc/nginx/certs/copernic.key \
        -out /etc/nginx/certs/copernic.crt \
        -subj "/C=FR/O=ESIEE Projet Copernic/CN=copernic"
    echo "Certificat HTTPS auto-signé créé"
fi
