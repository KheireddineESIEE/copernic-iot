// Outils communs à toutes les pages : appel de l'API, messages d'erreur, libellés.

// Envoie une requête à l'API et renvoie la réponse en JSON.
// En cas de problème, on lance une erreur avec un message compréhensible.
async function api(chemin, options = {}) {
  let reponse;
  try {
    reponse = await fetch("/api" + chemin, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (e) {
    // fetch échoue quand le serveur ne répond pas du tout (réseau coupé, conteneur arrêté)
    throw new Error("Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.");
  }

  if (reponse.status === 401) {
    throw new Error("Votre session a expiré. Reconnectez-vous pour continuer.");
  }
  if (reponse.status === 403) {
    throw new Error("Vous n'avez pas les droits pour faire cette action.");
  }
  if (reponse.status === 204) {
    return null; // succès sans contenu (désactivation)
  }

  const donnees = await reponse.json().catch(() => null);
  if (!reponse.ok) {
    const erreur = new Error(messageErreur(donnees, reponse.status));
    erreur.status = reponse.status;
    erreur.details = donnees;
    throw erreur;
  }
  return donnees;
}

// Traduit les erreurs renvoyées par l'API en phrases lisibles.
function messageErreur(donnees, status) {
  if (donnees && typeof donnees.detail === "string") {
    return donnees.detail;
  }
  if (donnees && Array.isArray(donnees.detail)) {
    return donnees.detail
      .map((e) => `${nomChamp(e.loc)} : ${traduire(e)}`)
      .join(" / ");
  }
  if (status >= 500) {
    return "Le serveur a rencontré un problème. Réessayez dans quelques instants.";
  }
  return `Erreur ${status}`;
}

function nomChamp(loc) {
  const noms = {
    external_id: "Identifiant", name: "Nom", type_code: "Type", room_id: "Salle",
    company_id: "Société", installed_at: "Date d'installation", admin_status: "État administratif",
    thresholds: "Seuils",
  };
  const champ = (loc || []).find((x) => noms[x]);
  return champ ? noms[champ] : "Champ";
}

function traduire(e) {
  const traductions = {
    missing: "obligatoire",
    string_too_short: "trop court",
    string_too_long: "trop long",
    string_pattern_mismatch: "format invalide",
  };
  return traductions[e.type] || e.msg.replace("Value error, ", "");
}

// Affiche un message vert (succès) ou rouge (erreur) dans un bloc de la page.
function afficherMessage(element, texte, type) {
  element.textContent = texte;
  element.className = "message " + type;
  element.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Libellés en français pour les états
const LIBELLES_COMM = { online: "En ligne", offline: "Hors ligne", unknown: "Inconnu" };
const LIBELLES_ADMIN = { active: "Actif", maintenance: "Maintenance", disabled: "Désactivé" };

function badgeComm(etat) {
  return `<span class="comm ${etat}">${LIBELLES_COMM[etat] || etat}</span>`;
}

function badgeAdmin(etat) {
  return `<span class="admin ${etat}">${LIBELLES_ADMIN[etat] || etat}</span>`;
}

// Date lisible en français, ou un tiret s'il n'y en a pas
function formatDate(valeur, avecHeure = true) {
  if (!valeur) return "-";
  const d = new Date(valeur);
  return avecHeure ? d.toLocaleString("fr-FR") : d.toLocaleDateString("fr-FR");
}

// Protège l'affichage : un nom contenant du HTML s'affiche comme du texte
function echapper(texte) {
  const div = document.createElement("div");
  div.textContent = texte ?? "";
  return div.innerHTML;
}
