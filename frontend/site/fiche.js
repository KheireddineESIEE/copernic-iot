// Page "Fiche capteur" : tout le détail d'un capteur, avec Modifier / Désactiver.

const message = document.getElementById("message");
const id = new URLSearchParams(window.location.search).get("id");  // l'id est dans l'adresse : fiche.html?id=3

function ligne(libelle, valeur) {
  return `<dt>${libelle}</dt><dd>${valeur}</dd>`;
}

async function chargerFiche() {
  const c = await api(`/sensors/${id}`);

  document.getElementById("titre").textContent = `${c.external_id} - ${c.name}`;
  const seuils = c.thresholds.length
    ? c.thresholds.map((s) =>
        `${echapper(s.metric)} : min ${s.min_value ?? "-"} / max ${s.max_value ?? "-"} ${echapper(c.type.unit || "")}`
      ).join("<br>")
    : "Aucun";

  document.getElementById("details").innerHTML =
    ligne("Identifiant", echapper(c.external_id)) +
    ligne("Nom", echapper(c.name)) +
    ligne("Type", `${echapper(c.type.label)} (${echapper(c.type.code)})`) +
    ligne("Bâtiment / étage / salle", `Copernic / ${echapper(c.floor)} / ${echapper(c.room)} - ${echapper(c.room_name)}`) +
    ligne("Société installatrice", echapper(c.company || "-")) +
    ligne("Modèle", echapper(c.model || "-")) +
    ligne("Numéro de série", echapper(c.serial_number || "-")) +
    ligne("Date d'installation", formatDate(c.installed_at, false)) +
    ligne("État administratif", badgeAdmin(c.admin_status)) +
    ligne("Communication", badgeComm(c.communication_status)) +
    ligne("Dernière communication", formatDate(c.last_seen)) +
    ligne("Seuils", seuils) +
    ligne("Créé le", formatDate(c.created_at)) +
    ligne("Modifié le", formatDate(c.updated_at));

  document.getElementById("btn-modifier").href = `capteur.html?id=${c.id}`;
  document.getElementById("btn-grafana").href =
    `/grafana/d/copernic-mesures?var-capteur=${encodeURIComponent(c.external_id)}`;
  const desactive = c.admin_status === "disabled";
  document.getElementById("btn-desactiver").style.display = desactive ? "none" : "inline-block";
  document.getElementById("btn-reactiver").style.display = desactive ? "inline-block" : "none";
  return c;
}

// Désactiver : on demande d'abord confirmation
document.getElementById("btn-desactiver").addEventListener("click", async () => {
  const titre = document.getElementById("titre").textContent;
  if (!confirm(`Désactiver le capteur ${titre} ?\n\nIl restera dans le référentiel avec son historique, mais sera marqué comme désactivé.`)) {
    return;
  }
  try {
    await api(`/sensors/${id}`, { method: "DELETE" });
    await chargerFiche();
    afficherMessage(message, "Le capteur a été désactivé.", "succes");
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
  }
});

document.getElementById("btn-reactiver").addEventListener("click", async () => {
  try {
    await api(`/sensors/${id}`, { method: "PATCH", body: JSON.stringify({ admin_status: "active" }) });
    await chargerFiche();
    afficherMessage(message, "Le capteur a été réactivé.", "succes");
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
  }
});

// Message laissé par la page de création / modification
if (sessionStorage.getItem("messageSucces")) {
  afficherMessage(message, sessionStorage.getItem("messageSucces"), "succes");
  sessionStorage.removeItem("messageSucces");
}

chargerFiche().catch((e) => afficherMessage(message, e.message, "erreur"));
