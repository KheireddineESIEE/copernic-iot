// Page "Parc des capteurs" : indicateurs, filtres, tableau trié et paginé.

const TAILLE_PAGE = 10;

// L'état de la page : quelle page, quel tri, quels filtres
let page = 1;
let tri = "external_id";
let ordre = "asc";

const message = document.getElementById("message");

// ---------- Remplir les menus déroulants depuis l'API ----------

function remplirSelect(select, elements, valeur, texte) {
  for (const el of elements) {
    const option = document.createElement("option");
    option.value = valeur(el);
    option.textContent = texte(el);
    select.appendChild(option);
  }
}

async function chargerListes() {
  const [etages, types, societes] = await Promise.all([
    api("/floors"), api("/sensor-types"), api("/companies"),
  ]);
  remplirSelect(document.getElementById("f-etage"), etages, (e) => e.id, (e) => `${e.code} - ${e.label}`);
  remplirSelect(document.getElementById("f-type"), types, (t) => t.code, (t) => t.label);
  remplirSelect(document.getElementById("f-societe"), societes, (s) => s.id, (s) => s.name);
  await chargerSalles();
}

// La liste des salles dépend de l'étage choisi
async function chargerSalles() {
  const etage = document.getElementById("f-etage").value;
  const select = document.getElementById("f-salle");
  select.innerHTML = '<option value="">Toutes</option>';
  const salles = await api("/rooms" + (etage ? `?floor_id=${etage}` : ""));
  remplirSelect(select, salles, (s) => s.id, (s) => `${s.room_code} - ${s.name}`);
}

// ---------- Indicateurs ----------

async function chargerIndicateurs() {
  const r = await api("/dashboard/summary");
  document.getElementById("ind-total").textContent = r.total;
  document.getElementById("ind-actifs").textContent = r.active;
  document.getElementById("ind-online").textContent = r.online;
  document.getElementById("ind-offline").textContent = r.offline;
  document.getElementById("ind-maintenance").textContent = r.maintenance;
}

// ---------- Tableau ----------

async function chargerCapteurs() {
  // On construit l'adresse avec les filtres choisis
  const params = new URLSearchParams({ page, page_size: TAILLE_PAGE, sort: tri, order: ordre });
  const filtres = {
    q: "f-recherche", floor_id: "f-etage", room_id: "f-salle",
    type: "f-type", company_id: "f-societe", status: "f-etat",
  };
  for (const [param, id] of Object.entries(filtres)) {
    const valeur = document.getElementById(id).value.trim();
    if (valeur) params.set(param, valeur);
  }

  const resultat = await api("/sensors?" + params.toString());
  const lignes = document.getElementById("lignes");

  if (resultat.items.length === 0) {
    lignes.innerHTML = '<tr><td colspan="9" class="vide">Aucun capteur ne correspond à ces filtres.</td></tr>';
  } else {
    lignes.innerHTML = resultat.items.map((c) => `
      <tr data-id="${c.id}">
        <td><strong>${echapper(c.external_id)}</strong></td>
        <td>${echapper(c.name)}</td>
        <td>${echapper(c.type.label)}</td>
        <td>${echapper(c.floor)}</td>
        <td>${echapper(c.room)}</td>
        <td>${echapper(c.company || "-")}</td>
        <td>${badgeComm(c.communication_status)}</td>
        <td>${formatDate(c.last_seen)}</td>
        <td>${badgeAdmin(c.admin_status)}</td>
      </tr>`).join("");
  }

  // Pagination
  const nbPages = Math.max(1, Math.ceil(resultat.total / TAILLE_PAGE));
  document.getElementById("info-pages").textContent =
    `Page ${page} sur ${nbPages} (${resultat.total} capteur${resultat.total > 1 ? "s" : ""})`;
  document.getElementById("page-prec").disabled = page <= 1;
  document.getElementById("page-suiv").disabled = page >= nbPages;

  // Flèche sur la colonne triée
  document.querySelectorAll("th.triable").forEach((th) => {
    th.textContent = th.textContent.replace(/ [▲▼]$/, "");
    if (th.dataset.tri === tri) th.textContent += ordre === "asc" ? " ▲" : " ▼";
  });
}

// Lance une fonction et affiche son erreur éventuelle dans le bandeau rouge
async function essayer(fonction) {
  try {
    await fonction();
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
  }
}

// ---------- Événements ----------

// Quand un filtre change, on revient à la page 1
for (const id of ["f-etage", "f-salle", "f-type", "f-societe", "f-etat"]) {
  document.getElementById(id).addEventListener("change", () => essayer(async () => {
    if (id === "f-etage") await chargerSalles();
    page = 1;
    await chargerCapteurs();
  }));
}

// Recherche : on attend que l'utilisateur arrête de taper (300 ms)
let minuteur;
document.getElementById("f-recherche").addEventListener("input", () => {
  clearTimeout(minuteur);
  minuteur = setTimeout(() => essayer(() => { page = 1; return chargerCapteurs(); }), 300);
});

// Clic sur un titre de colonne : tri croissant, puis décroissant
document.querySelectorAll("th.triable").forEach((th) => {
  th.addEventListener("click", () => essayer(() => {
    if (tri === th.dataset.tri) {
      ordre = ordre === "asc" ? "desc" : "asc";
    } else {
      tri = th.dataset.tri;
      ordre = "asc";
    }
    return chargerCapteurs();
  }));
});

document.getElementById("page-prec").addEventListener("click", () => essayer(() => { page--; return chargerCapteurs(); }));
document.getElementById("page-suiv").addEventListener("click", () => essayer(() => { page++; return chargerCapteurs(); }));

// Clic sur une ligne : ouvre la fiche détaillée du capteur
document.getElementById("lignes").addEventListener("click", (e) => {
  const ligne = e.target.closest("tr[data-id]");
  if (ligne) window.location.href = `fiche.html?id=${ligne.dataset.id}`;
});

// ---------- Démarrage ----------

essayer(async () => {
  await chargerListes();
  await Promise.all([chargerIndicateurs(), chargerCapteurs()]);
});

// Les états de communication changent tout seuls : on rafraîchit toutes les 30 secondes
setInterval(() => essayer(() => Promise.all([chargerIndicateurs(), chargerCapteurs()])), 30000);
