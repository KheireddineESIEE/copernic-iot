#!/bin/sh
set -e
mkdir -p livrables
: > livrables/images.txt
for image in copernic-api:1.0 copernic-frontend:1.0 copernic-ingestion:1.0 copernic-nodered:1.0 copernic-mosquitto:1.0; do
    fichier="livrables/$(echo "$image" | tr ':' '_').tar"
    docker save -o "$fichier" "$image"
    taille=$(du -h "$fichier" | cut -f1)
    echo "$image  ->  $fichier  ($taille)   chargement : docker load -i $(basename "$fichier")" | tee -a livrables/images.txt
done
