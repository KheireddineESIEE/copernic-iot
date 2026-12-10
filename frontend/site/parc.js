const TAILLE_PAGE = 10;

let page = 1;
let tri = "external_id";
let ordre = "asc";

const message = document.getElementById("message");

function remplirSelect(select, elements, valeur, texte) {
  for (const el of elements) {
    const option = document.createElement("option");
    option.value = valeur(el);
    option.textContent = texte(el);
    select.appendChild(option);
  }
}

let filtreBatiment = "";

async function chargerListes() {
  const batiment = await batimentActif();
  filtreBatiment = batiment ? String(batiment.id) : "";
  const [etages, types, societes] = await Promise.all([
    api(`/floors?building_id=${filtreBatiment}`), api("/sensor-types"), api("/companies"),
  ]);
  remplirSelect(document.getElementById("f-etage"), etages, (e) => e.id, (e) => `${e.code} - ${e.label}`);
  remplirSelect(document.getElementById("f-type"), types, (t) => t.code, (t) => t.label);
  remplirSelect(document.getElementById("f-societe"), societes, (s) => s.id, (s) => s.name);
  await chargerSalles();
}

async function chargerSalles() {
  const etage = document.getElementById("f-etage").value;
  const select = document.getElementById("f-salle");
  select.innerHTML = '<option value="">Toutes</option>';
  const salles = await api(etage ? `/rooms?floor_id=${etage}` : `/rooms?building_id=${filtreBatiment}`);
  remplirSelect(select, salles, (s) => s.id, (s) => nomSalle(s.room_code, s.name));
}

async function chargerIndicateurs() {
  const r = await api(`/dashboard/summary?building_id=${filtreBatiment}`);
  document.getElementById("ind-total").textContent = r.total;
  document.getElementById("ind-actifs").textContent = r.active;
  document.getElementById("ind-online").textContent = r.online;
  document.getElementById("ind-offline").textContent = r.offline;
  document.getElementById("ind-maintenance").textContent = r.maintenance;
}

async function chargerCapteurs() {
  const params = new URLSearchParams({ page, page_size: TAILLE_PAGE, sort: tri, order: ordre });
  if (filtreBatiment) params.set("building_id", filtreBatiment);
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

  const nbPages = Math.max(1, Math.ceil(resultat.total / TAILLE_PAGE));
  document.getElementById("info-pages").textContent =
    `Page ${page} sur ${nbPages} (${resultat.total} capteur${resultat.total > 1 ? "s" : ""})`;
  document.getElementById("page-prec").disabled = page <= 1;
  document.getElementById("page-suiv").disabled = page >= nbPages;

  document.querySelectorAll("th.triable").forEach((th) => {
    th.textContent = th.textContent.replace(/ [▲▼]$/, "");
    if (th.dataset.tri === tri) th.textContent += ordre === "asc" ? " ▲" : " ▼";
  });
}

async function essayer(fonction) {
  try {
    await fonction();
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
  }
}

for (const id of ["f-etage", "f-salle", "f-type", "f-societe", "f-etat"]) {
  document.getElementById(id).addEventListener("change", () => essayer(async () => {
    if (id === "f-etage") await chargerSalles();
    page = 1;
    await chargerCapteurs();
  }));
}

let minuteur;
document.getElementById("f-recherche").addEventListener("input", () => {
  clearTimeout(minuteur);
  minuteur = setTimeout(() => essayer(() => { page = 1; return chargerCapteurs(); }), 300);
});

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

document.getElementById("lignes").addEventListener("click", (e) => {
  const ligne = e.target.closest("tr[data-id]");
  if (ligne) window.location.href = `fiche.html?id=${ligne.dataset.id}`;
});

essayer(async () => {
  await chargerListes();
  await Promise.all([chargerIndicateurs(), chargerCapteurs()]);
});

setInterval(() => essayer(() => Promise.all([chargerIndicateurs(), chargerCapteurs()])), 30000);
