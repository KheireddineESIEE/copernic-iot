FROM nodered/node-red:4.0.5

# Module "Dashboard" (jauges, courbes, boutons), le même qu'au TP : page http://localhost:1880/ui
RUN npm install --no-fund --no-update-notifier node-red-dashboard@3.6.5

# Flux et réglages du projet, copiés dans /data à chaque démarrage
COPY --chown=node-red:node-red flows.json settings.js entrypoint.sh /copernic/
USER root
RUN chmod +x /copernic/entrypoint.sh
USER node-red

ENTRYPOINT ["/copernic/entrypoint.sh"]
