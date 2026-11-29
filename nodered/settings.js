module.exports = {
    flowFile: require("path").join(__dirname, "flows.json"),
    flowFilePretty: true,
    credentialSecret: false,
    uiPort: process.env.PORT || 1880,
    diagnostics: { enabled: false },
    logging: { console: { level: "info", metrics: false, audit: false } },
    editorTheme: { projects: { enabled: false } },
    functionGlobalContext: {},
    exportGlobalContextKeys: false,
};
