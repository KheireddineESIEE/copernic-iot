// Réglages de Node-RED pour le projet Copernic
module.exports = {
    flowFile: require("path").join(__dirname, "flows.json"),  // dans le dossier de données de Node-RED
    flowFilePretty: true,
    // Les identifiants MQTT sont écrits au démarrage depuis le .env (voir entrypoint.sh),
    // on ne les chiffre donc pas dans le fichier.
    credentialSecret: false,
    uiPort: process.env.PORT || 1880,
    diagnostics: { enabled: false },
    logging: { console: { level: "info", metrics: false, audit: false } },
    editorTheme: { projects: { enabled: false } },
    functionGlobalContext: {},
    exportGlobalContextKeys: false,
};
