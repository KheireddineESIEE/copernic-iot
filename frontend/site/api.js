const PAGE_CONNEXION = document.body.dataset.page === "login";

function session() {
  try {
    const s = JSON.parse(sessionStorage.getItem("session") || "null");
    if (s && s.expires_at * 1000 > Date.now()) return s;
  } catch (e) {}
  return null;
}

function ouvrirSession(r) {
  sessionStorage.setItem("session", JSON.stringify({ token: r.token, expires_at: r.expires_at, user: r.user }));
}

function fermerSession(expiree) {
  sessionStorage.removeItem("session");
  const retour = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.href = `login.html?retour=${retour}${expiree ? "&expire=1" : ""}`;
}

function estAdmin() {
  const s = session();
  return !!s && s.user.role === "admin";
}

async function api(chemin, options = {}) {
  const s = session();
  if (!s && !PAGE_CONNEXION) {
    fermerSession(false);
    throw new Error("Connexion requise.");
  }
  const entetes = { "Content-Type": "application/json" };
  if (s) entetes.Authorization = "Bearer " + s.token;

  let reponse;
  try {
    reponse = await fetch("/api" + chemin, { ...options, headers: entetes });
  } catch (e) {
    throw new Error("Impossible de joindre le serveur. Vérifiez votre connexion puis réessayez.");
  }

  if (reponse.status === 401 && chemin !== "/auth/login") {
    fermerSession(true);
    throw new Error("Votre session a expiré. Reconnectez-vous pour continuer.");
  }
  if (reponse.status === 403) {
    throw new Error("Vous n'avez pas les droits pour faire cette action (réservée aux administrateurs).");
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

function nomSalle(code, nom) {
  return nom ? `${code} - ${nom}` : code;
}

function echapper(texte) {
  const div = document.createElement("div");
  div.textContent = texte ?? "";
  return div.innerHTML;
}

let promesseBatiments = null;

function batiments() {
  if (!promesseBatiments) promesseBatiments = api("/buildings");
  return promesseBatiments;
}

function idBatimentMemorise() {
  try { return Number(localStorage.getItem("batiment")) || null; } catch (e) { return null; }
}

function memoriserBatiment(id) {
  try { localStorage.setItem("batiment", String(id)); } catch (e) {}
}

async function batimentActif() {
  const liste = await batiments();
  if (liste.length === 0) return null;
  return liste.find((b) => b.id === idBatimentMemorise()) || liste[0];
}

async function installerChoixBatiment() {
  const logo = document.querySelector(".sidebar .logo");
  if (!logo) return;
  const liste = await batiments();
  const actif = await batimentActif();
  const bloc = document.createElement("div");
  bloc.className = "choix-batiment";
  bloc.innerHTML = `<label for="choix-batiment">Bâtiment</label>
    <select id="choix-batiment">${liste.map((b) =>
      `<option value="${b.id}" ${actif && b.id === actif.id ? "selected" : ""}>${echapper(b.name)}</option>`).join("")}
    </select>`;
  logo.insertAdjacentElement("afterend", bloc);
  bloc.querySelector("select").addEventListener("change", (e) => {
    memoriserBatiment(e.target.value);
    window.location.reload();
  });
  const bas = document.querySelector(".sidebar-bas");
  if (bas && actif) bas.innerHTML = `${echapper(actif.name)}<br>Capteurs simulés`;
}

function installerSession() {
  if (PAGE_CONNEXION) return;
  const s = session();
  if (!s) {
    fermerSession(!!sessionStorage.getItem("session"));
    return;
  }
  document.body.classList.add(s.user.role === "admin" ? "role-admin" : "role-lecture");
  if (document.body.dataset.page === "admin" && s.user.role !== "admin") {
    window.location.href = "index.html";
    return;
  }
  const bas = document.querySelector(".sidebar-bas");
  if (bas) {
    const bloc = document.createElement("div");
    bloc.className = "utilisateur";
    bloc.innerHTML = `<div class="utilisateur-email">${echapper(s.user.email)}</div>
      <div class="utilisateur-role">${s.user.role === "admin" ? "Administrateur" : "Lecture seule"}</div>
      <a href="#" id="deconnexion">Se déconnecter</a>`;
    bas.parentNode.insertBefore(bloc, bas);
    document.getElementById("deconnexion").addEventListener("click", (e) => {
      e.preventDefault();
      sessionStorage.removeItem("session");
      window.location.href = "login.html";
    });
  }
}

const TYPES_ALARMES = [
  ["TEMP", "Température"], ["HUM", "Humidité"], ["CO2", "CO2"],
  ["ENV", "Multi-mesures"], ["SMOKE", "Fumée"], ["PRESENCE", "Présence"],
];

async function chargerAlarmes() {
  const zone = document.getElementById("alarmes");
  if (!zone) return;
  const batiment = await batimentActif();
  let alarmes;
  try {
    alarmes = await api(`/alarms${batiment ? `?building_id=${batiment.id}` : ""}`);
  } catch (e) {
    zone.innerHTML = `<p class="petit">Alarmes indisponibles pour le moment.</p>`;
    return;
  }
  zone.innerHTML = TYPES_ALARMES.map(([code, libelle]) => {
    const liste = alarmes.filter((a) => a.type === code);
    const lignes = liste.map((a) => `<li><strong>${echapper(a.external_id)}</strong> (${echapper(a.room)}) : ${echapper(a.message)}</li>`).join("");
    return `<div class="alarme-type ${liste.length ? "en-alarme" : "normal"}">
      <div class="alarme-entete"><span>${libelle}</span>
        <span class="alarme-etat">${liste.length ? `${liste.length} alarme${liste.length > 1 ? "s" : ""}` : "Normal"}</span></div>
      ${liste.length ? `<ul>${lignes}</ul>` : `<p class="petit">Aucune alarme</p>`}
    </div>`;
  }).join("");
  document.getElementById("alarmes-maj").textContent = "· mis à jour à " + new Date().toLocaleTimeString("fr-FR");
}

installerSession();
if (!PAGE_CONNEXION && session()) installerChoixBatiment().catch(() => {});
