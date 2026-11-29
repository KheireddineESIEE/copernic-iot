async function api(chemin, options = {}) {
  let reponse;
  try {
    reponse = await fetch("/api" + chemin, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (e) {
    throw new Error("Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.");
  }

  if (reponse.status === 401) {
    throw new Error("Votre session a expiré. Reconnectez-vous pour continuer.");
  }
  if (reponse.status === 403) {
    throw new Error("Vous n'avez pas les droits pour faire cette action.");
  }
  if (reponse.status === 204) {
    return null;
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

function afficherMessage(element, texte, type) {
  element.textContent = texte;
  element.className = "message " + type;
  element.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

const LIBELLES_COMM = { online: "En ligne", offline: "Hors ligne", unknown: "Inconnu" };
const LIBELLES_ADMIN = { active: "Actif", maintenance: "Maintenance", disabled: "Désactivé" };

function badgeComm(etat) {
  return `<span class="comm ${etat}">${LIBELLES_COMM[etat] || etat}</span>`;
}

function badgeAdmin(etat) {
  return `<span class="admin ${etat}">${LIBELLES_ADMIN[etat] || etat}</span>`;
}

function formatDate(valeur, avecHeure = true) {
  if (!valeur) return "-";
  const d = new Date(valeur);
  return avecHeure ? d.toLocaleString("fr-FR") : d.toLocaleDateString("fr-FR");
}

function echapper(texte) {
  const div = document.createElement("div");
  div.textContent = texte ?? "";
  return div.innerHTML;
}
