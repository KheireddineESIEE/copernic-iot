// Page "Déclarer / modifier un capteur" : formulaire avec contrôles avant envoi.
// Sans paramètre : création. Avec ?id=3 : modification du capteur 3.

const message = document.getElementById("message");
const formulaire = document.getElementById("formulaire");
const idCapteur = new URLSearchParams(window.location.search).get("id");
const modeModif = idCapteur !== null;

// Grandeurs mesurées par chaque type de capteur (pour proposer les bons seuils)
const GRANDEURS = {
  TEMP: [{ metric: "temperature", unite: "°C" }],
  HUM: [{ metric: "humidity", unite: "%" }],
  CO2: [{ metric: "co2", unite: "ppm" }],
  ENV: [
    { metric: "temperature", unite: "°C" },
    { metric: "humidity", unite: "%" },
    { metric: "co2", unite: "ppm" },
  ],
};

const FORMAT_ID = /^[A-Z0-9][A-Z0-9-]{2,49}$/;

// ---------- Outils d'affichage des erreurs sous chaque champ ----------

function erreurChamp(nom, texte) {
  const bloc = document.getElementById("c-" + nom);
  bloc.classList.add("invalide");
  bloc.querySelector(".erreur-champ").textContent = texte;
}

function effacerErreurs() {
  document.querySelectorAll(".champ").forEach((b) => {
    b.classList.remove("invalide");
    const zone = b.querySelector(".erreur-champ");
    if (zone) zone.textContent = "";
  });
}

function remplirSelect(select, elements, valeur, texte) {
  for (const el of elements) {
    const option = document.createElement("option");
    option.value = valeur(el);
    option.textContent = texte(el);
    select.appendChild(option);
  }
}

// ---------- Listes déroulantes alimentées par l'API ----------

async function chargerListes() {
  const [types, etages, societes] = await Promise.all([
    api("/sensor-types"), api("/floors"), api("/companies"),
  ]);
  remplirSelect(document.getElementById("type_code"), types, (t) => t.code, (t) => `${t.label} (${t.code})`);
  remplirSelect(document.getElementById("floor"), etages, (e) => e.id, (e) => `${e.code} - ${e.label}`);
  remplirSelect(document.getElementById("company_id"), societes, (s) => s.id, (s) => s.name);
}

// Les salles proposées dépendent de l'étage choisi
async function chargerSalles(etageId) {
  const select = document.getElementById("room_id");
  if (!etageId) {
    select.innerHTML = "<option value=''>Choisir d'abord l'étage</option>";
    select.disabled = true;
    return;
  }
  const salles = await api(`/rooms?floor_id=${etageId}`);
  select.innerHTML = "<option value=''>Choisir...</option>";
  remplirSelect(select, salles, (s) => s.id, (s) => `${s.room_code} - ${s.name}`);
  select.disabled = false;
}

// Affiche une ligne min / max par grandeur du type choisi
function afficherSeuils(typeCode, seuilsExistants = []) {
  const zone = document.getElementById("seuils");
  const grandeurs = GRANDEURS[typeCode];
  if (!grandeurs) {
    zone.innerHTML = '<p class="aide">Ce type de capteur n\'a pas de seuil numérique.</p>';
    return;
  }
  zone.innerHTML = grandeurs.map((g) => {
    const existant = seuilsExistants.find((s) => s.metric === g.metric) || {};
    return `
      <div class="seuil" data-metric="${g.metric}">
        <strong>${g.metric} (${g.unite})</strong>
        <div><label>Minimum</label><input type="number" step="any" class="seuil-min" value="${existant.min_value ?? ""}"></div>
        <div><label>Maximum</label><input type="number" step="any" class="seuil-max" value="${existant.max_value ?? ""}"></div>
      </div>`;
  }).join("");
}

// ---------- Contrôles avant envoi (côté navigateur) ----------

async function identifiantDejaPris(externalId) {
  // On cherche l'identifiant exact dans le référentiel
  const r = await api(`/sensors?q=${encodeURIComponent(externalId)}&page_size=100`);
  return r.items.some((c) => c.external_id === externalId);
}

function lireSeuils() {
  const seuils = [];
  document.querySelectorAll(".seuil").forEach((ligne) => {
    const min = ligne.querySelector(".seuil-min").value;
    const max = ligne.querySelector(".seuil-max").value;
    if (min !== "" || max !== "") {
      seuils.push({
        metric: ligne.dataset.metric,
        min_value: min === "" ? null : Number(min),
        max_value: max === "" ? null : Number(max),
      });
    }
  });
  return seuils;
}

async function verifier(donnees) {
  let ok = true;
  if (!modeModif) {
    if (!donnees.external_id) {
      erreurChamp("external_id", "L'identifiant est obligatoire."); ok = false;
    } else if (!FORMAT_ID.test(donnees.external_id)) {
      erreurChamp("external_id", "Format invalide : majuscules, chiffres et tirets uniquement (3 caractères minimum)."); ok = false;
    } else if (await identifiantDejaPris(donnees.external_id)) {
      erreurChamp("external_id", "Cet identifiant est déjà utilisé par un autre capteur."); ok = false;
    }
  }
  if (donnees.name.length < 3) { erreurChamp("name", "Le nom doit faire au moins 3 caractères."); ok = false; }
  if (!donnees.type_code) { erreurChamp("type_code", "Choisissez un type."); ok = false; }
  if (!document.getElementById("floor").value) { erreurChamp("floor", "Choisissez un étage."); ok = false; }
  if (!donnees.room_id) { erreurChamp("room_id", "Choisissez une salle."); ok = false; }
  if (donnees.installed_at && donnees.installed_at > new Date().toISOString().slice(0, 10)) {
    erreurChamp("installed_at", "La date d'installation ne peut pas être dans le futur."); ok = false;
  }
  for (const s of donnees.thresholds) {
    if (s.min_value !== null && s.max_value !== null && s.min_value >= s.max_value) {
      erreurChamp("thresholds", `Seuil ${s.metric} : le minimum doit être plus petit que le maximum.`); ok = false;
    }
  }
  return ok;
}

// ---------- Envoi du formulaire ----------

formulaire.addEventListener("submit", async (e) => {
  e.preventDefault();               // on empêche le rechargement de la page
  effacerErreurs();
  message.className = "message";

  const valeur = (id) => document.getElementById(id).value.trim();
  const donnees = {
    external_id: valeur("external_id").toUpperCase(),
    name: valeur("name"),
    type_code: valeur("type_code"),
    room_id: valeur("room_id") ? Number(valeur("room_id")) : null,
    company_id: valeur("company_id") ? Number(valeur("company_id")) : null,
    model: valeur("model") || null,
    serial_number: valeur("serial_number") || null,
    installed_at: valeur("installed_at") || null,
    admin_status: valeur("admin_status"),
    thresholds: lireSeuils(),
  };

  const bouton = document.getElementById("btn-enregistrer");
  bouton.disabled = true;           // évite un double envoi
  try {
    if (!(await verifier(donnees))) {
      afficherMessage(message, "Le formulaire contient des erreurs, corrigez les champs en rouge.", "erreur");
      return;
    }
    let capteur;
    if (modeModif) {
      delete donnees.external_id;   // l'identifiant ne se modifie pas
      capteur = await api(`/sensors/${idCapteur}`, { method: "PATCH", body: JSON.stringify(donnees) });
      sessionStorage.setItem("messageSucces", "Les modifications ont bien été enregistrées.");
    } else {
      capteur = await api("/sensors", { method: "POST", body: JSON.stringify(donnees) });
      sessionStorage.setItem("messageSucces", `Le capteur ${capteur.external_id} a bien été créé.`);
    }
    window.location.href = `fiche.html?id=${capteur.id}`;   // on affiche la fiche du capteur
  } catch (err) {
    if (err.status === 409) erreurChamp("external_id", err.message);
    afficherMessage(message, err.message, "erreur");
  } finally {
    bouton.disabled = false;
  }
});

// ---------- Événements des listes ----------

document.getElementById("floor").addEventListener("change", (e) =>
  chargerSalles(e.target.value).catch((err) => afficherMessage(message, err.message, "erreur"))
);
document.getElementById("type_code").addEventListener("change", (e) => afficherSeuils(e.target.value, lireSeuils()));
document.getElementById("external_id").addEventListener("input", (e) => {
  e.target.value = e.target.value.toUpperCase();   // on passe en majuscules en direct
});

// ---------- Démarrage ----------

async function demarrer() {
  document.getElementById("installed_at").max = new Date().toISOString().slice(0, 10);
  await chargerListes();

  if (modeModif) {
    // On pré-remplit le formulaire avec le capteur existant
    const c = await api(`/sensors/${idCapteur}`);
    document.getElementById("titre").textContent = `Modifier le capteur ${c.external_id}`;
    document.getElementById("titre-page").textContent = "Modifier un capteur";
    document.title = `Modifier ${c.external_id} - Copernic`;
    document.getElementById("lien-nouveau").classList.remove("actif");
    document.getElementById("btn-annuler").href = `fiche.html?id=${c.id}`;

    const champId = document.getElementById("external_id");
    champId.value = c.external_id;
    champId.readOnly = true;
    document.getElementById("name").value = c.name;
    document.getElementById("type_code").value = c.type.code;
    document.getElementById("floor").value = c.floor_id;
    await chargerSalles(c.floor_id);
    document.getElementById("room_id").value = c.room_id;
    document.getElementById("company_id").value = c.company_id ?? "";
    document.getElementById("model").value = c.model ?? "";
    document.getElementById("serial_number").value = c.serial_number ?? "";
    document.getElementById("installed_at").value = c.installed_at ?? "";
    document.getElementById("admin_status").value = c.admin_status;
    afficherSeuils(c.type.code, c.thresholds);
  }
}

demarrer().catch((e) => afficherMessage(message, e.message, "erreur"));
