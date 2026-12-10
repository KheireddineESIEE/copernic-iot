const message = document.getElementById("message");
const id = new URLSearchParams(window.location.search).get("id");
let capteur = null;
let iframeChargee = false;

function ligne(libelle, valeur) {
  return `<dt>${libelle}</dt><dd>${valeur}</dd>`;
}

function depuis(date) {
  const s = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

function afficherDetails(c) {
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
    ligne("Bâtiment / étage / salle", `${echapper(c.building.name)} / ${echapper(c.floor)} / ${echapper(nomSalle(c.room, c.room_name))}`) +
    ligne("Société installatrice", echapper(c.company || "-")) +
    ligne("Modèle", echapper(c.model || "-")) +
    ligne("Numéro de série", echapper(c.serial_number || "-")) +
    ligne("Date d'installation", formatDate(c.installed_at, false)) +
    ligne("État administratif", badgeAdmin(c.admin_status)) +
    ligne("Seuils", seuils) +
    ligne("Créé le", formatDate(c.created_at)) +
    ligne("Modifié le", formatDate(c.updated_at));

  document.getElementById("btn-modifier").href = `capteur.html?id=${c.id}`;
  document.getElementById("btn-grafana").href =
    `/grafana/d/copernic-capteur?var-capteur=${encodeURIComponent(c.external_id)}`;
  const desactive = c.admin_status === "disabled";
  document.getElementById("btn-desactiver").style.display = desactive ? "none" : "inline-block";
  document.getElementById("btn-reactiver").style.display = desactive ? "inline-block" : "none";

  document.getElementById("topic").innerHTML =
    `Topic MQTT : <code>copernic/${echapper(c.building.code)}/${echapper(c.floor)}/${echapper(c.room)}/${echapper(c.external_id)}/telemetry</code>`;
}

function etape(etat, titre, detail) {
  const icones = { fait: "✓", attente: "", arret: "–" };
  return `<li class="etape ${etat}">
    <span class="etape-rond">${icones[etat] ?? ""}</span>
    <div><div class="etape-titre">${titre}</div><div class="etape-detail">${detail}</div></div>
  </li>`;
}

function afficherDirect(c) {
  const statut = document.getElementById("statut-direct");
  const recu = !!c.last_seen;
  const desactive = c.admin_status === "disabled";

  if (desactive) {
    statut.className = "statut-direct arret";
    statut.innerHTML = "Capteur désactivé : la simulation est arrêtée et ses messages sont refusés";
  } else if (!recu) {
    statut.className = "statut-direct attente";
    statut.innerHTML = `<span class="pulse"></span>En attente du premier message (créé il y a ${depuis(c.created_at)})`;
  } else if (c.communication_status === "online") {
    statut.className = "statut-direct en-ligne";
    statut.innerHTML = `<span class="pulse"></span>En ligne, dernier message il y a ${depuis(c.last_seen)}`;
  } else {
    statut.className = "statut-direct hors-ligne";
    statut.innerHTML = `Hors ligne : plus aucun message depuis ${depuis(c.last_seen)}`;
  }

  const suite = desactive ? "arret" : recu ? "fait" : "attente";
  document.getElementById("etapes").innerHTML =
    etape("fait", "Capteur enregistré", "L'API a validé la fiche et l'a rangée dans PostgreSQL") +
    etape(suite, "Simulé par Node-RED", recu ? "Node-RED a trouvé le capteur dans le référentiel" : "Node-RED relit le référentiel toutes les 10 s") +
    etape(suite, "Publié sur MQTT", "Le message JSON passe par le broker Mosquitto") +
    etape(suite, "Vérifié et stocké", "Le service d'ingestion contrôle le message et l'écrit dans InfluxDB") +
    etape(suite, "Affiché en direct", "Grafana lit InfluxDB, la courbe apparaît ci-dessous");

  if (recu && !iframeChargee) {
    document.getElementById("grafana-direct").src =
      `/grafana/d-solo/copernic-capteur/copernic-capteur?orgId=1&panelId=1&theme=light` +
      `&from=now-15m&to=now&refresh=5s&var-capteur=${encodeURIComponent(c.external_id)}`;
    iframeChargee = true;
  }
  document.getElementById("bloc-grafana").style.display = recu ? "block" : "none";
}

async function chargerFiche() {
  capteur = await api(`/sensors/${id}`);
  afficherDetails(capteur);
  afficherDirect(capteur);
  document.getElementById("maj").textContent = "Mis à jour à " + new Date().toLocaleTimeString("fr-FR");
  return capteur;
}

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

if (sessionStorage.getItem("messageSucces")) {
  afficherMessage(message, sessionStorage.getItem("messageSucces"), "succes");
  sessionStorage.removeItem("messageSucces");
}

chargerFiche()
  .then(() => {
    setInterval(() => chargerFiche().catch(() => {}), 3000);
    setInterval(() => capteur && afficherDirect(capteur), 1000);
  })
  .catch((e) => afficherMessage(message, e.message, "erreur"));
