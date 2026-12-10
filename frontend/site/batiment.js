const message = document.getElementById("message");
let batiment = null;
let sallesDuBatiment = [];

async function charger() {
  promesseBatiments = null;
  batiment = await batimentActif();
  if (!batiment) {
    document.getElementById("nom-batiment").textContent = "Aucun bâtiment";
    document.getElementById("infos-batiment").textContent = "Commencez par ajouter un bâtiment.";
    document.getElementById("form-batiment").style.display = "block";
    document.getElementById("liste-etages").innerHTML = "";
    return;
  }

  const filtre = `building_id=${batiment.id}`;
  const [etages, salles] = await Promise.all([api(`/floors?${filtre}`), api(`/rooms?${filtre}`)]);
  sallesDuBatiment = salles;

  document.getElementById("titre-page").textContent = `Bâtiment ${batiment.name}`;
  document.getElementById("nom-batiment").textContent = `${batiment.name} (${batiment.code})`;
  document.getElementById("infos-batiment").textContent =
    `${etages.length} étage(s), ${salles.length} salle(s), ${batiment.sensors} capteur(s)` +
    (batiment.address ? ` · ${batiment.address}` : "");

  const choix = document.getElementById("salle-etage");
  const avant = choix.value;
  choix.innerHTML = etages
    .map((e) => `<option value="${e.id}">${echapper(e.code)} - ${echapper(e.label)}</option>`)
    .join("");
  if (avant && etages.some((e) => String(e.id) === avant)) choix.value = avant;

  const html = [...etages].reverse().map((e) => {
    const sesSalles = salles.filter((s) => s.floor_id === e.id);
    const capteursEtage = sesSalles.reduce((n, s) => n + s.sensors, 0);
    const cartes = sesSalles.map((s) => `
      <div class="carte-salle" data-carte="${s.id}">
        <div><strong>${echapper(s.room_code)}</strong><br><span class="petit">${echapper(s.name || "")}</span></div>
        <div class="carte-salle-bas">
          <span class="petit">${s.sensors} capteur${s.sensors > 1 ? "s" : ""}</span>
          <button class="lien-danger admin-seulement" data-salle="${s.id}">Supprimer</button>
        </div>
      </div>`).join("");
    return `
      <div class="bat-ligne">
        <div class="bat-etage">
          <strong>${echapper(e.code)}</strong><br><span class="petit">${echapper(e.label)}</span>
          ${capteursEtage === 0 ? `<br><button class="lien-danger admin-seulement" data-etage="${e.id}" data-nom="${echapper(e.code)}" data-salles="${sesSalles.length}">Supprimer</button>` : ""}
        </div>
        <div class="bat-salles">${cartes || '<span class="petit">Aucune salle pour l\'instant</span>'}</div>
      </div>`;
  }).join("");
  document.getElementById("liste-etages").innerHTML =
    html || '<p class="petit">Aucun étage pour l\'instant : ajoutez-en un avec le formulaire.</p>';
}

async function envoyer(chemin, corps, succes) {
  try {
    const r = await api(chemin, { method: "POST", body: JSON.stringify(corps) });
    afficherMessage(message, succes, "succes");
    return r;
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
    return null;
  }
}

document.getElementById("btn-nouveau-batiment").addEventListener("click", () => {
  const f = document.getElementById("form-batiment");
  f.style.display = f.style.display === "none" ? "block" : "none";
});
document.getElementById("btn-annuler-batiment").addEventListener("click", () => {
  document.getElementById("form-batiment").style.display = "none";
});

document.getElementById("form-batiment").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = document.getElementById("bat-code").value.trim().toUpperCase();
  const name = document.getElementById("bat-nom").value.trim();
  const address = document.getElementById("bat-adresse").value.trim() || null;
  if (!code || !name) {
    afficherMessage(message, "Remplissez le code et le nom du bâtiment.", "erreur");
    return;
  }
  const cree = await envoyer("/buildings", { code, name, address }, `Le bâtiment ${name} a été créé.`);
  if (cree) {
    memoriserBatiment(cree.id);
    sessionStorage.setItem("messageSucces", `Le bâtiment ${name} a été créé. Ajoutez maintenant ses étages et ses salles.`);
    window.location.reload();
  }
});

document.getElementById("btn-suppr-batiment").addEventListener("click", async () => {
  if (!batiment) return;
  if (batiment.sensors > 0) {
    afficherMessage(message, `Le bâtiment ${batiment.name} contient encore ${batiment.sensors} capteur(s). Déplacez-les ou supprimez ses salles en les déplaçant d'abord.`, "erreur");
    return;
  }
  if (!confirm(`Supprimer le bâtiment ${batiment.name}, avec tous ses étages et ses salles ?`)) return;
  try {
    await api(`/buildings/${batiment.id}`, { method: "DELETE" });
    try { localStorage.removeItem("batiment"); } catch (e) {}
    sessionStorage.setItem("messageSucces", `Le bâtiment ${batiment.name} a été supprimé.`);
    window.location.reload();
  } catch (err) {
    afficherMessage(message, err.message, "erreur");
  }
});

document.getElementById("form-etage").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = document.getElementById("etage-code").value.trim().toUpperCase();
  const label = document.getElementById("etage-label").value.trim();
  const niveau = document.getElementById("etage-niveau").value;
  if (!batiment || !code || !label || niveau === "") {
    afficherMessage(message, "Remplissez le code, le nom et le niveau de l'étage.", "erreur");
    return;
  }
  if (await envoyer("/floors", { building_id: batiment.id, code, label, level_number: Number(niveau) }, `L'étage ${code} a été ajouté.`)) {
    e.target.reset();
    await charger();
  }
});

document.getElementById("form-salle").addEventListener("submit", async (e) => {
  e.preventDefault();
  const floor_id = Number(document.getElementById("salle-etage").value);
  const room_code = document.getElementById("salle-code").value.trim().toUpperCase();
  const name = document.getElementById("salle-nom").value.trim();
  if (!floor_id || !room_code) {
    afficherMessage(message, "Choisissez l'étage, puis remplissez le code de la salle.", "erreur");
    return;
  }
  if (await envoyer("/rooms", { floor_id, room_code, name: name || null }, `La salle ${room_code} a été ajoutée.`)) {
    document.getElementById("salle-code").value = "";
    document.getElementById("salle-nom").value = "";
    await charger();
  }
});

function proposerDeplacement(salle) {
  const carte = document.querySelector(`[data-carte="${salle.id}"]`);
  const autres = sallesDuBatiment.filter((s) => s.id !== salle.id);
  if (autres.length === 0) {
    afficherMessage(message, "Il n'y a aucune autre salle où déplacer ses capteurs : créez-en une d'abord.", "erreur");
    return;
  }
  carte.querySelector(".carte-salle-bas").innerHTML = `
    <div class="deplacer">
      <span class="petit">Déplacer ses ${salle.sensors} capteur(s) vers :</span>
      <select class="deplacer-vers">${autres.map((s) =>
        `<option value="${s.id}">${echapper(nomSalle(s.room_code, s.name))}</option>`).join("")}</select>
      <div class="deplacer-boutons">
        <button class="danger petit-bouton" data-confirmer="${salle.id}">Déplacer et supprimer</button>
        <button class="secondaire petit-bouton" data-annuler="1">Annuler</button>
      </div>
    </div>`;
}

document.getElementById("liste-etages").addEventListener("click", async (e) => {
  const cible = e.target.closest("button");
  if (!cible) return;

  if (cible.dataset.annuler) { await charger(); return; }

  if (cible.dataset.confirmer) {
    const carte = cible.closest(".carte-salle");
    const vers = carte.querySelector(".deplacer-vers").value;
    try {
      await api(`/rooms/${cible.dataset.confirmer}?move_to=${vers}`, { method: "DELETE" });
      afficherMessage(message, "Les capteurs ont été déplacés et la salle a été supprimée.", "succes");
      await charger();
    } catch (err) {
      afficherMessage(message, err.message, "erreur");
    }
    return;
  }

  if (cible.dataset.salle) {
    const salle = sallesDuBatiment.find((s) => String(s.id) === cible.dataset.salle);
    if (salle.sensors > 0) { proposerDeplacement(salle); return; }
    if (!confirm(`Supprimer la salle ${salle.room_code} ?`)) return;
    try {
      await api(`/rooms/${salle.id}`, { method: "DELETE" });
      afficherMessage(message, `La salle ${salle.room_code} a été supprimée.`, "succes");
      await charger();
    } catch (err) {
      afficherMessage(message, err.message, "erreur");
    }
    return;
  }

  if (cible.dataset.etage) {
    const n = Number(cible.dataset.salles);
    const texte = n ? `Supprimer l'étage ${cible.dataset.nom} et ses ${n} salle(s) vides ?` : `Supprimer l'étage ${cible.dataset.nom} ?`;
    if (!confirm(texte)) return;
    try {
      await api(`/floors/${cible.dataset.etage}`, { method: "DELETE" });
      afficherMessage(message, `L'étage ${cible.dataset.nom} a été supprimé.`, "succes");
      await charger();
    } catch (err) {
      afficherMessage(message, err.message, "erreur");
    }
  }
});

if (sessionStorage.getItem("messageSucces")) {
  afficherMessage(message, sessionStorage.getItem("messageSucces"), "succes");
  sessionStorage.removeItem("messageSucces");
}

charger().catch((e) => afficherMessage(message, e.message, "erreur"));
