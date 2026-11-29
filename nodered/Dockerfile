FROM nodered/node-red:4.0.5

RUN npm install --no-fund --no-update-notifier node-red-dashboard@3.6.5

COPY --chown=node-red:node-red flows.json settings.js entrypoint.sh /copernic/
USER root
RUN chmod +x /copernic/entrypoint.sh
USER node-red

ENTRYPOINT ["/copernic/entrypoint.sh"]
