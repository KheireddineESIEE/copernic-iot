const message = document.getElementById("message");

const ETATS = [
  { cle: "online", libelle: "En ligne", couleur: "#16a34a" },
  { cle: "offline", libelle: "Hors ligne", couleur: "#dc2626" },
  { cle: "unknown", libelle: "Inconnu", couleur: "#9ca3af" },
  { cle: "maintenance", libelle: "En maintenance", couleur: "#f97316" },
  { cle: "disabled", libelle: "Désactivé", couleur: "#e5e7eb" },
];

function etatVisuel(c) {
  if (c.admin_status === "disabled") return "disabled";
  if (c.admin_status === "maintenance") return "maintenance";
  return c.communication_status;
}

function afficherTuiles(r) {
  document.getElementById("ind-total").textContent = r.total;
  document.getElementById("ind-actifs").textContent = r.active;
  document.getElementById("ind-online").textContent = r.online;
  document.getElementById("ind-offline").textContent = r.offline;
  document.getElementById("ind-maintenance").textContent = r.maintenance;
}

function afficherAnneau(capteurs) {
  const comptes = {};
  for (const c of capteurs) comptes[etatVisuel(c)] = (comptes[etatVisuel(c)] || 0) + 1;

  const total = capteurs.length || 1;
  let debut = 0;
  const parts = [];
  for (const e of ETATS) {
    const n = comptes[e.cle] || 0;
    if (n === 0) continue;
    const fin = debut + (n / total) * 360;
    parts.push(`${e.couleur} ${debut}deg ${fin}deg`);
    debut = fin;
  }
  document.getElementById("anneau").style.background =
    parts.length ? `conic-gradient(${parts.join(", ")})` : "#f1f5f9";
  document.getElementById("anneau-total").textContent = capteurs.length;

  document.getElementById("legende").innerHTML = ETATS.map((e) => `
    <li><span class="carre" style="background:${e.couleur}"></span>${e.libelle}<span class="nb">${comptes[e.cle] || 0}</span></li>
  `).join("");
}

function afficherBarres(idZone, comptes, libelles) {
  const max = Math.max(1, ...Object.values(comptes));
  const zone = document.getElementById(idZone);
  const entrees = Object.entries(libelles);
  zone.innerHTML = entrees.map(([cle, libelle]) => {
    const n = comptes[cle] || 0;
    return `
      <div class="barre-ligne">
        <span>${echapper(libelle)}</span>
        <div class="barre-fond"><div class="barre" style="width:${(n / max) * 100}%"></div></div>
        <span class="nb">${n}</span>
      </div>`;
  }).join("");
}

function afficherPlan(etages, salles, capteurs) {
  const parEtageHautEnBas = [...etages].sort((a, b) => b.level_number - a.level_number);
  document.getElementById("plan").innerHTML = parEtageHautEnBas.map((etage) => {
    const sallesEtage = salles.filter((s) => s.floor_id === etage.id);
    const cases = sallesEtage.map((salle) => {
      const capteursSalle = capteurs.filter((c) => c.room_id === salle.id);
      const points = capteursSalle.length
        ? capteursSalle.map((c) => {
            const etat = etatVisuel(c);
            const libelle = ETATS.find((e) => e.cle === etat).libelle;
            return `<a class="point ${etat}" href="fiche.html?id=${c.id}" title="${echapper(c.external_id)} - ${echapper(c.type.label)} - ${libelle}"></a>`;
          }).join("")
        : '<span class="aucun">Aucun capteur</span>';
      return `
        <div class="salle">
          <div class="code">${echapper(salle.room_code)}</div>
          <div class="nom">${echapper(salle.name || "")}</div>
          <div class="points">${points}</div>
        </div>`;
    }).join("");
    return `
      <div class="etage-ligne">
        <div class="etage-nom">${echapper(etage.code)}<span>${echapper(etage.label)}</span></div>
        <div class="salles">${cases || '<span class="aucun">Aucune salle</span>'}</div>
      </div>`;
  }).join("");
}

function afficherSurveillance(capteurs) {
  const aSurveiller = [
    ...capteurs.filter((c) => c.admin_status === "active" && c.communication_status === "offline"),
    ...capteurs.filter((c) => c.admin_status === "maintenance"),
  ];
  const liste = document.getElementById("surveiller");
  if (aSurveiller.length === 0) {
    liste.innerHTML = '<li class="petit">Aucun capteur hors ligne ni en maintenance.</li>';
    return;
  }
  liste.innerHTML = aSurveiller.slice(0, 8).map((c) => `
    <li>
      <a href="fiche.html?id=${c.id}"><strong>${echapper(c.external_id)}</strong><br><span class="petit">${echapper(c.room)} - ${echapper(c.name)}</span></a>
      ${c.admin_status === "maintenance" ? badgeAdmin("maintenance") : badgeComm(c.communication_status)}
    </li>`).join("");
}

function afficherDerniers(capteurs) {
  const derniers = [...capteurs].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 5);
  document.getElementById("derniers").innerHTML = derniers.map((c) => `
    <li>
      <a href="fiche.html?id=${c.id}"><strong>${echapper(c.external_id)}</strong><br><span class="petit">${echapper(c.type.label)} - ${echapper(c.room)}</span></a>
      <span class="petit">${formatDate(c.created_at)}</span>
    </li>`).join("");
}

async function charger() {
  const batiment = await batimentActif();
  const filtre = batiment ? `building_id=${batiment.id}` : "";
  const [resume, etages, salles, types, resultat] = await Promise.all([
    api(`/dashboard/summary?${filtre}`),
    api(`/floors?${filtre}`),
    api(`/rooms?${filtre}`),
    api("/sensor-types"),
    api(`/sensors?page_size=100&sort=external_id&${filtre}`),
  ]);
  if (batiment) document.getElementById("titre-plan").textContent = `Plan du bâtiment ${batiment.name}`;
  const capteurs = resultat.items;

  afficherTuiles(resume);
  afficherAnneau(capteurs);
  afficherBarres("par-type", resume.by_type,
    Object.fromEntries(types.map((t) => [t.code, t.label])));
  afficherBarres("par-etage", resume.by_floor,
    Object.fromEntries(etages.map((e) => [e.code, `${e.code} - ${e.label}`])));
  afficherPlan(etages, salles, capteurs);
  afficherSurveillance(capteurs);
  afficherDerniers(capteurs);

  document.getElementById("maj").textContent =
    "Mis à jour à " + new Date().toLocaleTimeString("fr-FR");
  message.className = "message";
}

async function essayer() {
  try {
    await charger();
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
  }
}

essayer();
setInterval(essayer, 30000);

chargerAlarmes();
setInterval(chargerAlarmes, 5000);
