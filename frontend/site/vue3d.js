import * as THREE from "three";
import { OrbitControls } from "./lib/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "./lib/CSS2DRenderer.js";

const P = {
  fond: 0xeef2f6, sol: 0xe7e2d6, pelouse: 0xb8d18e, route: 0x615d69, ligne: 0xf5f5f0,
  mur: 0xf6f6f3, vitre: 0x3c4858, toit: 0xdedcd6, technique: 0xb9bcc2,
  feuillage: [0x8db866, 0x7aa95a, 0x9cc36f], tronc: 0x8a6a4b,
  dalle: 0xfafaf8, cloison: 0xffffff, couloir: 0xece6da,
};
const COULEURS = { online: 0x22c55e, offline: 0xef4444, unknown: 0x9ca3af, maintenance: 0xf97316, disabled: 0x94a3b8 };
const PASTELS = { online: 0xbbf7d0, offline: 0xfecaca, unknown: 0xeceff3, maintenance: 0xfed7aa, disabled: 0xeceff3 };
const LIBELLES = { online: "En ligne", offline: "Hors ligne", unknown: "Inconnu", maintenance: "Maintenance", disabled: "Désactivé" };
const GRAVITE = { offline: 4, maintenance: 3, online: 2, unknown: 1, disabled: 0 };

const LOT = 46;
const ROUTE = 9;
const H_ETAGE = 3.2;

const conteneur = document.getElementById("scene");
const message = document.getElementById("message");
const infos = document.getElementById("infos");

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
conteneur.appendChild(renderer.domElement);

const etiquettes = new CSS2DRenderer();
etiquettes.domElement.className = "etiquettes-3d";
conteneur.appendChild(etiquettes.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(P.fond);
scene.fog = new THREE.Fog(P.fond, 220, 520);

const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 1200);
const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
controles.autoRotate = true;
controles.autoRotateSpeed = 0.5;
controles.maxPolarAngle = Math.PI * 0.46;
controles.minDistance = 12;
controles.maxDistance = 420;

scene.add(new THREE.HemisphereLight(0xffffff, 0xd6d0bd, 1.1));
const soleil = new THREE.DirectionalLight(0xffffff, 1.5);
soleil.position.set(90, 140, 70);
soleil.castShadow = true;
soleil.shadow.mapSize.set(2048, 2048);
Object.assign(soleil.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, far: 500 });
soleil.shadow.bias = -0.0005;
scene.add(soleil);

const materiaux = {};
function mat(couleur, options = {}) {
  const cle = couleur + JSON.stringify(options);
  if (!materiaux[cle]) materiaux[cle] = new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.85, ...options });
  return materiaux[cle];
}

function boite(l, h, p, couleur, x = 0, y = 0, z = 0, options) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(l, h, p), mat(couleur, options));
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function etiquette(html, classe, x, y, z) {
  const div = document.createElement("div");
  div.className = classe;
  div.innerHTML = html;
  const objet = new CSS2DObject(div);
  objet.position.set(x, y, z);
  return objet;
}

function etatVisuel(c) {
  if (c.admin_status === "disabled") return "disabled";
  if (c.admin_status === "maintenance") return "maintenance";
  return c.communication_status;
}

function pire(capteurs) {
  let e = "unknown";
  let g = -1;
  for (const c of capteurs) {
    const v = etatVisuel(c);
    if (GRAVITE[v] > g) { g = GRAVITE[v]; e = v; }
  }
  return capteurs.length ? e : "unknown";
}

function vider(groupe) {
  groupe.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.element) o.element.remove();
  });
  groupe.clear();
}

const monde = new THREE.Group();
const campus = new THREE.Group();
const interieur = new THREE.Group();
const effets = new THREE.Group();
monde.add(campus, interieur, effets);
scene.add(monde);

const nuage = new THREE.Group();
const nuageForme = new THREE.Mesh(
  new THREE.IcosahedronGeometry(4, 1),
  new THREE.MeshBasicMaterial({ color: 0x0ea5e9, wireframe: true, transparent: true, opacity: 0.7 })
);
nuage.add(nuageForme);
nuage.add(etiquette("Mosquitto, ingestion, InfluxDB", "etiquette-nuage", 0, 6.5, 0));
scene.add(nuage);

let donnees = { batiments: [], etages: [], salles: [], capteurs: [] };
let lots = new Map();
let cliquablesCampus = [];
let antennes = new Map();
let voitures = [];
let ondes = [];
let paquets = [];
let signatureCampus = "";
let signatureInterieur = "";
let mode = "campus";
let batimentOuvert = null;
let etageAffiche = "tous";
let badges = new Map();
let derniersVus = new Map();
let premierChargement = true;
let selection = null;
let survolBatiment = null;
let vol = null;
let mesures = {};
let alarmes = {};
let sols = new Map();

function positionLot(index, total) {
  const colonnes = Math.min(3, Math.max(1, total));
  const lignes = Math.ceil(total / colonnes);
  const pas = LOT + ROUTE;
  const c = index % colonnes;
  const l = Math.floor(index / colonnes);
  return new THREE.Vector3((c - (colonnes - 1) / 2) * pas, 0, (l - (lignes - 1) / 2) * pas);
}

function style(b) {
  const nom = `${b.name} ${b.code}`.toLowerCase();
  if (nom.includes("copernic") || b.code === "COP") return "copernic";
  if (nom.includes("perrault") || nom.includes("esiee")) return "peigne";
  if (nom.includes("lavoisier")) return "lavoisier";
  return "tour";
}

function facade(groupe, l, p, n, x, z, couleurMur = P.mur) {
  for (let i = 0; i < n; i++) {
    const y = i * H_ETAGE;
    groupe.add(boite(l, 0.9, p, couleurMur, x, y, z));
    groupe.add(boite(l - 0.3, H_ETAGE - 0.9, p - 0.3, P.vitre, x, y + 0.9, z, { roughness: 0.2, metalness: 0.3 }));
  }
  groupe.add(boite(l + 0.3, 0.5, p + 0.3, P.toit, x, n * H_ETAGE, z));
}

function construireBatiment(b, nEtages) {
  const g = new THREE.Group();
  const n = nEtages > 0 ? nEtages : 3;
  const s = style(b);
  let sommet;
  if (s === "copernic") {
    facade(g, 26, 5.5, n, 0, -5.5);
    facade(g, 26, 5.5, n, 0, 5.5);
    facade(g, 5, 5.5, n, -10.5, 0);
    facade(g, 5, 5.5, n, 10.5, 0);
    const verriere = new THREE.Mesh(
      new THREE.BoxGeometry(16, 0.2, 5.5),
      new THREE.MeshStandardMaterial({ color: 0x9fd3ec, transparent: true, opacity: 0.55, roughness: 0.1 })
    );
    verriere.position.set(0, n * H_ETAGE + 0.4, 0);
    g.add(verriere);
    g.add(boite(3, 1.2, 2, P.technique, -6, n * H_ETAGE + 0.5, -5.5));
    g.add(boite(3, 1.2, 2, P.technique, 6, n * H_ETAGE + 0.5, 5.5));
    sommet = new THREE.Vector3(8, n * H_ETAGE + 0.5, -5.5);
  } else if (s === "peigne") {
    const hauteur = Math.min(n, 3);
    facade(g, 30, 6, hauteur, 0, -10, 0xf1f3f5);
    for (const x of [-11, -3.5, 4]) facade(g, 5, 13, Math.max(1, hauteur - 1), x, 2.5);
    const gymnase = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 5, 40), mat(0xe8edf2));
    gymnase.scale.set(1.4, 1, 1);
    gymnase.position.set(12, 2.5, 6);
    gymnase.castShadow = true;
    g.add(gymnase);
    g.add(boite(30, 0.4, 2, 0x94a3b8, 0, hauteur * H_ETAGE + 0.5, -10, { metalness: 0.5 }));
    sommet = new THREE.Vector3(-12, hauteur * H_ETAGE + 0.9, -10);
  } else if (s === "lavoisier") {
    facade(g, 22, 7, n, -2, -7);
    facade(g, 7, 15, n, 9.5, 4);
    g.add(boite(4, 1.2, 3, P.technique, -6, n * H_ETAGE + 0.5, -7));
    sommet = new THREE.Vector3(9.5, n * H_ETAGE + 0.5, 6);
  } else {
    facade(g, 14, 11, n, 0, 0);
    g.add(boite(6, 0.3, 3, 0x94a3b8, 0, 2.8, 6.6, { metalness: 0.4 }));
    g.add(boite(3, 1.2, 3, P.technique, -3, n * H_ETAGE + 0.5, -2));
    sommet = new THREE.Vector3(4, n * H_ETAGE + 0.5, 2);
  }

  return { groupe: g, sommet };
}

function construireAntenne(sommet) {
  const g = new THREE.Group();
  g.position.copy(sommet);
  const tige = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.18, 4, 8),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.4 })
  );
  tige.position.y = 2;
  g.add(tige);
  const lampe = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x9ca3af, emissive: 0x9ca3af, emissiveIntensity: 0.9 })
  );
  lampe.position.y = 4.3;
  g.add(lampe);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1.2, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x9ca3af, transparent: true, opacity: 0.25, depthWrite: false })
  );
  halo.position.y = 4.3;
  g.add(halo);
  return { groupe: g, lampe, halo, etat: "unknown" };
}

function arbre(x, z, echelle) {
  const g = new THREE.Group();
  const tronc = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 2, 6), mat(P.tronc));
  tronc.position.y = 1;
  tronc.castShadow = true;
  g.add(tronc);
  const feuilles = new THREE.Mesh(
    new THREE.ConeGeometry(1.6, 4.2, 7),
    mat(P.feuillage[Math.floor(Math.abs(Math.sin(x * 12.9 + z * 78.2)) * 3)], { flatShading: true })
  );
  feuilles.position.y = 3.8;
  feuilles.castShadow = true;
  g.add(feuilles);
  g.position.set(x, 0, z);
  g.scale.setScalar(echelle);
  return g;
}

function construireCampus() {
  vider(campus);
  lots = new Map();
  cliquablesCampus = [];
  antennes = new Map();
  voitures = [];

  const total = Math.max(1, donnees.batiments.length);
  const colonnes = Math.min(3, total);
  const lignes = Math.ceil(total / colonnes);
  const pas = LOT + ROUTE;
  const largeur = colonnes * pas + ROUTE;
  const profondeur = lignes * pas + ROUTE;

  const sol = new THREE.Mesh(new THREE.PlaneGeometry(largeur + 60, profondeur + 60), mat(P.sol));
  sol.rotation.x = -Math.PI / 2;
  sol.receiveShadow = true;
  campus.add(sol);

  const routeMat = mat(P.route);
  const ligneMat = mat(P.ligne);
  for (let c = 0; c <= colonnes; c++) {
    const x = (c - colonnes / 2) * pas;
    const r = new THREE.Mesh(new THREE.PlaneGeometry(ROUTE - 2, profondeur), routeMat);
    r.rotation.x = -Math.PI / 2;
    r.position.set(x, 0.02, 0);
    r.receiveShadow = true;
    campus.add(r);
    for (let z = -profondeur / 2 + 2; z < profondeur / 2; z += 5) {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 2.2), ligneMat);
      t.rotation.x = -Math.PI / 2;
      t.position.set(x, 0.04, z);
      campus.add(t);
    }
    voitures.push(voiture(x - 1.5, true, -profondeur / 2, profondeur, 1));
    voitures.push(voiture(x + 1.5, true, -profondeur / 2, profondeur, -1));
  }
  for (let l = 0; l <= lignes; l++) {
    const z = (l - lignes / 2) * pas;
    const r = new THREE.Mesh(new THREE.PlaneGeometry(largeur, ROUTE - 2), routeMat);
    r.rotation.x = -Math.PI / 2;
    r.position.set(0, 0.03, z);
    r.receiveShadow = true;
    campus.add(r);
    for (let x = -largeur / 2 + 2; x < largeur / 2; x += 5) {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.3), ligneMat);
      t.rotation.x = -Math.PI / 2;
      t.position.set(x, 0.05, z);
      campus.add(t);
    }
    voitures.push(voiture(z + 1.5, false, -largeur / 2, largeur, 1));
  }

  donnees.batiments.forEach((b, i) => {
    const centre = positionLot(i, total);
    const lot = new THREE.Group();
    lot.position.copy(centre);

    const pelouse = new THREE.Mesh(new THREE.PlaneGeometry(LOT - 4, LOT - 4), mat(P.pelouse));
    pelouse.rotation.x = -Math.PI / 2;
    pelouse.position.y = 0.06;
    pelouse.receiveShadow = true;
    lot.add(pelouse);

    const bord = (LOT - 4) / 2 - 2.5;
    for (let k = -bord; k <= bord; k += 5.5) {
      for (const [x, z] of [[k, -bord], [k, bord], [-bord, k], [bord, k]]) {
        if (Math.sin(x * 3.1 + z * 1.7 + i) > -0.2) lot.add(arbre(x, z, 0.75 + 0.35 * Math.abs(Math.sin(x + z))));
      }
    }

    const nEtages = donnees.etages.filter((e) => e.building_id === b.id).length;
    const { groupe, sommet } = construireBatiment(b, nEtages);
    groupe.traverse((o) => { if (o.isMesh) { o.userData.idBatiment = b.id; cliquablesCampus.push(o); } });
    lot.add(groupe);

    const antenne = construireAntenne(sommet);
    lot.add(antenne.groupe);
    antennes.set(b.id, antenne);

    const panneau = etiquette("", "etiquette-batiment", 0, Math.max(1, nEtages) * H_ETAGE + 9, 0);
    panneau.element.addEventListener("click", () => ouvrirBatiment(b.id));
    lot.add(panneau);

    campus.add(lot);
    lots.set(b.id, { lot, batiment: groupe, panneau, centre, nEtages });
  });

  nuage.position.set(0, 55, 0);
  mettreAJourEtatsCampus();
}

function voiture(fixe, vertical, debut, longueur, sens) {
  const couleurs = [0xef4444, 0x3b82f6, 0xf59e0b, 0xf8fafc, 0x22c55e];
  const g = new THREE.Group();
  const c = couleurs[Math.floor(Math.random() * couleurs.length)];
  g.add(boite(2, 0.9, 3.8, c, 0, 0.3, 0, { roughness: 0.4 }));
  g.add(boite(1.7, 0.7, 2, 0x1f2937, 0, 1.2, -0.2, { roughness: 0.2 }));
  if (!vertical) g.rotation.y = Math.PI / 2;
  if (sens < 0) g.rotation.y += Math.PI;
  campus.add(g);
  return { g, fixe, vertical, debut, longueur, sens, vitesse: 5 + Math.random() * 4, decalage: Math.random() * longueur };
}

function mettreAJourEtatsCampus() {
  for (const b of donnees.batiments) {
    const info = lots.get(b.id);
    if (!info) continue;
    const ids = new Set(sallesDe(b.id).map((s) => s.id));
    const ceux = donnees.capteurs.filter((c) => ids.has(c.room_id));
    const enLigne = ceux.filter((c) => etatVisuel(c) === "online").length;
    const horsLigne = ceux.filter((c) => etatVisuel(c) === "offline").length;
    const nbAlarmes = ceux.reduce((n, c) => n + (alarmes[c.external_id] || []).filter((a) => a.categorie !== "hors_ligne").length, 0);
    const etat = horsLigne || nbAlarmes ? "offline" : enLigne ? "online" : "unknown";
    info.panneau.element.className = `etiquette-batiment ${etat}${nbAlarmes ? " alarme" : ""}`;
    info.panneau.element.innerHTML = `<strong>${echapper(b.name)}</strong>
      <span>${ceux.length} capteur${ceux.length > 1 ? "s" : ""} · ${enLigne} en ligne${horsLigne ? ` · <b>${horsLigne} hors ligne</b>` : ""}</span>
      ${nbAlarmes ? `<span class="alarme-texte">${nbAlarmes} alarme${nbAlarmes > 1 ? "s" : ""} en cours</span>` : ""}
      <em>Cliquer pour entrer</em>`;
    const a = antennes.get(b.id);
    if (a && a.etat !== etat) {
      a.etat = etat;
      a.lampe.material.color.setHex(COULEURS[etat]);
      a.lampe.material.emissive.setHex(COULEURS[etat]);
      a.halo.material.color.setHex(COULEURS[etat]);
    }
  }
}

function sallesDe(idBatiment) {
  const etages = new Set(donnees.etages.filter((e) => e.building_id === idBatiment).map((e) => e.id));
  return donnees.salles.filter((s) => etages.has(s.floor_id));
}

const SALLE_L = 6;
const SALLE_P = 5;
const COULOIR = 2.6;
const H_MUR = 2.2;
const EP = 0.18;
const ESPACE_ETAGES = 7;

const ICONES = {
  TEMP: '<path d="M10 14V5a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0z"/>',
  HUM: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  CO2: '<path d="M6 17a4 4 0 0 1 0-8 6 6 0 0 1 11.5 1.5A3.5 3.5 0 0 1 17 17z"/>',
  ENV: '<path d="M4 12h4l2-5 4 10 2-5h4"/>',
  PRESENCE: '<circle cx="12" cy="7" r="3"/><path d="M6 20a6 6 0 0 1 12 0"/>',
  SMOKE: '<path d="M8 20c-2-3 2-5 0-8M12 20c-2-3 2-5 0-8M16 20c-2-3 2-5 0-8"/><path d="M5 6h14"/>',
};

function valeurTexte(c) {
  const m = mesures[c.external_id];
  if (!m) return etatVisuel(c) === "disabled" ? "désactivé" : "en attente…";
  const v = m.valeurs;
  const parts = [];
  if (v.temperature !== undefined) parts.push(`${v.temperature.toFixed(1)} °C`);
  if (v.humidity !== undefined) parts.push(`${Math.round(v.humidity)} %`);
  if (v.co2 !== undefined) parts.push(`${Math.round(v.co2)} ppm`);
  if (v.presence !== undefined) parts.push(v.presence === true || v.presence === 1 ? "présence" : "personne");
  if (v.smoke_detected !== undefined) parts.push(v.smoke_detected === true || v.smoke_detected === 1 ? "FUMÉE !" : "pas de fumée");
  return parts.join(" · ") || "-";
}

function mur(groupe, l, p, x, z) {
  groupe.add(boite(l, H_MUR, p, P.cloison, x, 0.15, z, { roughness: 0.95 }));
}

function construireInterieur() {
  vider(interieur);
  badges = new Map();
  sols = new Map();
  if (!batimentOuvert) return;
  const info = lots.get(batimentOuvert);
  if (!info) return;
  interieur.position.copy(info.centre);

  const etages = donnees.etages
    .filter((e) => e.building_id === batimentOuvert)
    .sort((a, b) => a.level_number - b.level_number);
  const salles = sallesDe(batimentOuvert);
  const maxSalles = Math.max(2, ...etages.map((e) => salles.filter((s) => s.floor_id === e.id).length));
  const parRangee = Math.ceil(maxSalles / 2);
  const largeur = parRangee * SALLE_L + 2;
  const profondeur = 2 * SALLE_P + COULOIR + 2;

  const visibles = etageAffiche === "tous" ? etages : etages.filter((e) => String(e.id) === etageAffiche);
  visibles.forEach((etage, rang) => {
    const g = new THREE.Group();
    g.position.y = rang * ESPACE_ETAGES;

    const dalle = boite(largeur, 0.3, profondeur, P.dalle, 0, -0.15, 0, { roughness: 0.9 });
    g.add(dalle);
    const couloir = new THREE.Mesh(new THREE.PlaneGeometry(largeur - 2, COULOIR), mat(P.couloir));
    couloir.rotation.x = -Math.PI / 2;
    couloir.position.y = 0.16;
    couloir.receiveShadow = true;
    g.add(couloir);
    g.add(etiquette(`<strong>${echapper(etage.code)}</strong><small>${echapper(etage.label)}</small>`,
      "etiquette-etage", -largeur / 2 - 3, 0.6, profondeur / 2));

    const sesSalles = salles.filter((s) => s.floor_id === etage.id);
    sesSalles.forEach((salle, i) => {
      const rangee = i % 2;
      const col = Math.floor(i / 2);
      const x = -largeur / 2 + 1 + col * SALLE_L + SALLE_L / 2;
      const z = rangee === 0 ? COULOIR / 2 + SALLE_P / 2 : -(COULOIR / 2 + SALLE_P / 2);
      const ceux = donnees.capteurs.filter((c) => c.room_id === salle.id);

      const sol = new THREE.Mesh(
        new THREE.PlaneGeometry(SALLE_L - EP, SALLE_P - EP),
        new THREE.MeshStandardMaterial({ color: PASTELS[pire(ceux)], roughness: 0.9 })
      );
      sol.rotation.x = -Math.PI / 2;
      sol.position.set(x, 0.17, z);
      sol.receiveShadow = true;
      sol.userData.salle = salle.id;
      sols.set(salle.id, sol);
      g.add(sol);

      const fond = rangee === 0 ? z + SALLE_P / 2 : z - SALLE_P / 2;
      const facadeCouloir = rangee === 0 ? z - SALLE_P / 2 : z + SALLE_P / 2;
      mur(g, SALLE_L, EP, x, fond);
      mur(g, EP, SALLE_P, x - SALLE_L / 2, z);
      if (col === parRangee - 1 || i + 2 >= sesSalles.length) mur(g, EP, SALLE_P, x + SALLE_L / 2, z);
      const porte = 1.3;
      const segment = (SALLE_L - porte) / 2;
      mur(g, segment, EP, x - SALLE_L / 2 + segment / 2, facadeCouloir);
      mur(g, segment - 1.2, EP, x + SALLE_L / 2 - (segment - 1.2) / 2, facadeCouloir);

      g.add(etiquette(`${echapper(salle.room_code)}${salle.name ? `<small>${echapper(salle.name)}</small>` : ""}`,
        "etiquette-salle-claire", x, 0.3, z + (rangee === 0 ? 1.2 : -1.2)));

      const colonnes = Math.ceil(Math.sqrt(ceux.length || 1));
      ceux.forEach((c, j) => {
        const cx = x + ((j % colonnes) - (colonnes - 1) / 2) * 3.2;
        const cz = z + (Math.floor(j / colonnes) - (Math.ceil(ceux.length / colonnes) - 1) / 2) * 1.6 - (rangee === 0 ? 0.6 : -0.6);
        const etat = etatVisuel(c);
        const hauteur = 2.9 + j * 2.4;
        const objet = etiquette(
          `<span class="badge-rond"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICONES[c.type.code] || ICONES.ENV}</svg></span>
           <span class="badge-texte"><b>${echapper(c.external_id)}</b><span class="badge-valeur">${valeurTexte(c)}</span></span>`,
          `badge-capteur ${etat}`, cx, hauteur, cz);
        objet.element.addEventListener("click", (e) => { e.stopPropagation(); afficherInfos(c.id); });
        g.add(objet);
        const pied = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, hauteur - 0.3, 6), mat(0xcbd5e1));
        pied.position.set(cx, (hauteur - 0.3) / 2 + 0.15, cz);
        g.add(pied);
        badges.set(c.id, { objet, position: new THREE.Vector3(cx, rang * ESPACE_ETAGES + hauteur, cz) });
      });
    });
    interieur.add(g);
  });
}

function mettreAJourBadges() {
  for (const c of donnees.capteurs) {
    const b = badges.get(c.id);
    if (!b) continue;
    const el = b.objet.element;
    const etat = etatVisuel(c);
    for (const e of Object.keys(LIBELLES)) el.classList.toggle(e, e === etat);
    const liste = alarmes[c.external_id] || [];
    el.classList.toggle("alarme", liste.length > 0);
    el.title = liste.map((a) => a.message).join("\n");
    el.querySelector(".badge-valeur").textContent = valeurTexte(c);
  }
  for (const [idSalle, sol] of sols) {
    const ceux = donnees.capteurs.filter((c) => c.room_id === idSalle);
    const enAlarme = ceux.some((c) => (alarmes[c.external_id] || []).length);
    sol.material.color.setHex(enAlarme ? 0xfca5a5 : PASTELS[pire(ceux)]);
  }
}

async function chargerAlarmesVue() {
  let liste;
  try {
    liste = await api("/alarms");
  } catch (e) {
    return;
  }
  alarmes = {};
  for (const a of liste) (alarmes[a.external_id] = alarmes[a.external_id] || []).push(a);
  mettreAJourBadges();
  mettreAJourEtatsCampus();
  if (selection) afficherInfos(selection);
}

const horloge = new THREE.Clock();
const dernierEffet = new Map();

function lancerOnde(position, couleur = COULEURS.online, taille = 1) {
  const anneau = new THREE.Mesh(
    new THREE.RingGeometry(0.5 * taille, 0.62 * taille, 48),
    new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
  );
  anneau.rotation.x = -Math.PI / 2;
  anneau.position.copy(position);
  effets.add(anneau);
  ondes.push({ maillage: anneau, debut: horloge.elapsedTime, duree: 1.4, croissance: 6 });
}

function lancerPaquet(depart) {
  const paquet = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), new THREE.MeshBasicMaterial({ color: 0x0ea5e9 }));
  paquet.position.copy(depart);
  effets.add(paquet);
  const arrivee = nuage.position.clone();
  const milieu = depart.clone().lerp(arrivee, 0.5);
  milieu.y += 12;
  paquets.push({ maillage: paquet, courbe: new THREE.QuadraticBezierCurve3(depart.clone(), milieu, arrivee), debut: horloge.elapsedTime, duree: 1.6 });
}

function nouveauMessage(c) {
  const batiment = donnees.etages.find((e) => e.id === (donnees.salles.find((s) => s.id === c.room_id) || {}).floor_id);
  if (!batiment) return;
  const idBat = batiment.building_id;
  if (mode === "batiment" && idBat === batimentOuvert) {
    const b = badges.get(c.id);
    if (b) {
      const p = interieur.localToWorld(b.position.clone());
      lancerOnde(new THREE.Vector3(p.x, p.y - 2.7, p.z), COULEURS.online, 1);
      lancerPaquet(p);
      const el = b.objet.element;
      el.classList.remove("ping");
      void el.offsetWidth;
      el.classList.add("ping");
    }
    return;
  }
  if (mode === "campus") {
    const t = horloge.elapsedTime;
    if (t - (dernierEffet.get(idBat) || 0) < 0.8) return;
    dernierEffet.set(idBat, t);
    const a = antennes.get(idBat);
    if (!a) return;
    const p = a.lampe.getWorldPosition(new THREE.Vector3());
    lancerOnde(p, COULEURS.online, 2);
    lancerPaquet(p);
  }
}

function afficherInfos(id) {
  const c = donnees.capteurs.find((x) => x.id === id);
  if (!c) { infos.style.display = "none"; selection = null; return; }
  selection = id;
  const etat = etatVisuel(c);
  const dernier = c.last_seen ? `il y a ${Math.max(0, Math.round((Date.now() - new Date(c.last_seen)) / 1000))} s` : "jamais";
  infos.innerHTML = `
    <div class="infos-titre"><span class="pastille ${etat}"></span>${echapper(c.external_id)}</div>
    <div class="infos-ligne">${echapper(c.name)}</div>
    <div class="infos-ligne"><span>Type</span>${echapper(c.type.label)}</div>
    <div class="infos-ligne"><span>Salle</span>${echapper(c.floor)} / ${echapper(nomSalle(c.room, c.room_name))}</div>
    <div class="infos-ligne"><span>État</span>${LIBELLES[etat]}</div>
    <div class="infos-ligne"><span>Dernière mesure</span>${valeurTexte(c)}</div>
    <div class="infos-ligne"><span>Dernier message</span>${dernier}</div>
    ${(alarmes[c.external_id] || []).map((al) => `<div class="infos-ligne infos-alarme">${echapper(al.message)}</div>`).join("")}
    <div class="infos-boutons">
      <a class="bouton" href="fiche.html?id=${c.id}">Ouvrir la fiche</a>
      <button class="secondaire" id="fermer-infos">Fermer</button>
    </div>`;
  infos.style.display = "block";
  document.getElementById("fermer-infos").addEventListener("click", () => { infos.style.display = "none"; selection = null; });
}

function voler(versPosition, versCible, duree = 1.6) {
  vol = {
    dePos: camera.position.clone(), deCible: controles.target.clone(),
    versPos: versPosition, versCible, debut: horloge.elapsedTime, duree,
  };
}

function vueCampus(instantane) {
  const total = Math.max(1, donnees.batiments.length);
  const colonnes = Math.min(3, total);
  const lignes = Math.ceil(total / colonnes);
  const taille = Math.max(colonnes, lignes) * (LOT + ROUTE);
  const pos = new THREE.Vector3(taille * 0.95 + 30, taille * 0.75 + 40, taille * 1.05 + 30);
  const cible = new THREE.Vector3(0, 6, 0);
  if (instantane) { camera.position.copy(pos); controles.target.copy(cible); controles.update(); }
  else voler(pos, cible);
}

function vueBatiment() {
  const info = lots.get(batimentOuvert);
  if (!info) return;
  const nb = etageAffiche === "tous" ? Math.max(1, info.nEtages) : 1;
  const h = (nb - 1) * ESPACE_ETAGES;
  const c = info.centre;
  voler(
    new THREE.Vector3(c.x + 26 + h * 0.6, h + 30, c.z + 34 + h * 0.6),
    new THREE.Vector3(c.x, h / 2 + 1, c.z)
  );
}

function majPanneauNavigation() {
  const nav = document.getElementById("navigation-3d");
  if (mode === "campus") {
    nav.innerHTML = `<div class="nav-titre">Campus</div>
      <div class="petit-clair">${donnees.batiments.length} bâtiment(s) · cliquez sur un bâtiment pour entrer</div>`;
    return;
  }
  const b = donnees.batiments.find((x) => x.id === batimentOuvert);
  const etages = donnees.etages.filter((e) => e.building_id === batimentOuvert).sort((a, z) => a.level_number - z.level_number);
  nav.innerHTML = `<button class="secondaire" id="btn-retour">← Retour au campus</button>
    <div class="nav-titre">${echapper(b ? b.name : "")}</div>
    <div class="onglets-etages">
      <button data-etage="tous" class="${etageAffiche === "tous" ? "actif" : ""}">Tous</button>
      ${etages.map((e) => `<button data-etage="${e.id}" class="${etageAffiche === String(e.id) ? "actif" : ""}">${echapper(e.code)}</button>`).join("")}
    </div>`;
  document.getElementById("btn-retour").addEventListener("click", retourCampus);
  nav.querySelectorAll("[data-etage]").forEach((bouton) => bouton.addEventListener("click", () => {
    etageAffiche = bouton.dataset.etage;
    construireInterieur();
    majPanneauNavigation();
    vueBatiment();
  }));
}

function afficherExterieurs(visible, sauf) {
  for (const [id, info] of lots) {
    info.panneau.visible = visible;
    const garder = visible || id !== sauf;
    info.batiment.visible = garder;
    const a = antennes.get(id);
    if (a) a.groupe.visible = garder;
  }
}

async function chargerMesures() {
  if (mode !== "batiment") return;
  try {
    mesures = await api(`/measurements/latest?building_id=${batimentOuvert}`);
  } catch (e) {
    mesures = {};
  }
  mettreAJourBadges();
  if (selection) afficherInfos(selection);
}

function ouvrirBatiment(id) {
  mode = "batiment";
  batimentOuvert = id;
  etageAffiche = "tous";
  memoriserBatiment(id);
  const choix = document.getElementById("choix-batiment");
  if (choix) choix.value = id;
  controles.autoRotate = false;
  document.getElementById("btn-rotation").textContent = "Rotation automatique";
  afficherExterieurs(false, id);
  signatureInterieur = "";
  construireInterieur();
  majPanneauNavigation();
  compter();
  vueBatiment();
  chargerMesures();
}

function retourCampus() {
  mode = "campus";
  batimentOuvert = null;
  vider(interieur);
  badges = new Map();
  afficherExterieurs(true);
  majPanneauNavigation();
  compter();
  vueCampus(false);
}

const souris = new THREE.Vector2();
const rayon = new THREE.Raycaster();

function viserBatiment(e) {
  if (mode !== "campus") return null;
  const r = renderer.domElement.getBoundingClientRect();
  souris.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  souris.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  rayon.setFromCamera(souris, camera);
  const t = rayon.intersectObjects(cliquablesCampus)[0];
  return t ? t.object.userData.idBatiment : null;
}

renderer.domElement.addEventListener("pointermove", (e) => {
  const id = viserBatiment(e);
  if (id !== survolBatiment) {
    if (survolBatiment && lots.get(survolBatiment)) lots.get(survolBatiment).panneau.element.classList.remove("survol");
    survolBatiment = id;
    if (id && lots.get(id)) lots.get(id).panneau.element.classList.add("survol");
  }
  renderer.domElement.style.cursor = id ? "pointer" : "grab";
});
let pointDepart = null;
renderer.domElement.addEventListener("pointerdown", (e) => { pointDepart = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!pointDepart || Math.hypot(e.clientX - pointDepart[0], e.clientY - pointDepart[1]) > 5) return;
  const id = viserBatiment(e);
  if (id) ouvrirBatiment(id);
});

document.getElementById("btn-rotation").addEventListener("click", (e) => {
  controles.autoRotate = !controles.autoRotate;
  e.target.textContent = controles.autoRotate ? "Arrêter la rotation" : "Rotation automatique";
});
document.getElementById("btn-recentrer").addEventListener("click", () => (mode === "campus" ? vueCampus(false) : vueBatiment()));

function redimensionner() {
  const { clientWidth: l, clientHeight: h } = conteneur;
  renderer.setSize(l, h);
  etiquettes.setSize(l, h);
  camera.aspect = l / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(redimensionner).observe(conteneur);

function lisser(a) { return a < 0.5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2; }

function animer() {
  requestAnimationFrame(animer);
  horloge.getDelta();
  const t = horloge.elapsedTime;

  if (vol) {
    const a = Math.min(1, (t - vol.debut) / vol.duree);
    const k = lisser(a);
    camera.position.lerpVectors(vol.dePos, vol.versPos, k);
    controles.target.lerpVectors(vol.deCible, vol.versCible, k);
    if (a >= 1) vol = null;
  }

  nuageForme.rotation.y = t * 0.3;
  nuageForme.rotation.x = t * 0.15;

  for (const a of antennes.values()) {
    const p = Math.sin(t * 3 + a.groupe.position.x);
    if (a.etat === "offline") {
      const allume = Math.sin(t * 7) > 0;
      a.lampe.material.emissiveIntensity = allume ? 1.3 : 0.1;
      a.halo.material.opacity = allume ? 0.4 : 0.05;
    } else {
      a.lampe.material.emissiveIntensity = 0.9;
      a.halo.scale.setScalar(1 + 0.25 * p);
      a.halo.material.opacity = a.etat === "online" ? 0.2 + 0.1 * p : 0.08;
    }
  }

  for (const v of voitures) {
    const d = ((v.decalage + t * v.vitesse) % v.longueur);
    const pos = v.sens > 0 ? v.debut + d : v.debut + v.longueur - d;
    if (v.vertical) v.g.position.set(v.fixe, 0, pos);
    else v.g.position.set(pos, 0, v.fixe);
  }

  ondes = ondes.filter((o) => {
    const a = (t - o.debut) / o.duree;
    if (a >= 1) { effets.remove(o.maillage); o.maillage.geometry.dispose(); o.maillage.material.dispose(); return false; }
    o.maillage.scale.setScalar(1 + a * o.croissance);
    o.maillage.material.opacity = 0.9 * (1 - a);
    return true;
  });
  paquets = paquets.filter((p) => {
    const a = (t - p.debut) / p.duree;
    if (a >= 1) { effets.remove(p.maillage); p.maillage.geometry.dispose(); p.maillage.material.dispose(); return false; }
    p.maillage.position.copy(p.courbe.getPoint(lisser(a)));
    return true;
  });

  controles.update();
  renderer.render(scene, camera);
  etiquettes.render(scene, camera);
}

function compter() {
  let liste = donnees.capteurs;
  if (mode === "batiment") {
    const ids = new Set(sallesDe(batimentOuvert).map((s) => s.id));
    liste = liste.filter((c) => ids.has(c.room_id));
  }
  const n = { online: 0, offline: 0, unknown: 0, maintenance: 0, disabled: 0 };
  liste.forEach((c) => { n[etatVisuel(c)] += 1; });
  for (const [cle, valeur] of Object.entries(n)) document.getElementById("n-" + cle).textContent = valeur;
}

async function rafraichir() {
  const [batiments, etages, salles, resultat] = await Promise.all([
    api("/buildings"), api("/floors"), api("/rooms"), api("/sensors?page_size=100"),
  ]);
  const anciens = donnees.capteurs;
  donnees = { batiments, etages, salles, capteurs: resultat.items };

  const sigCampus = JSON.stringify([batiments.map((b) => [b.id, b.name, b.code]), etages.map((e) => [e.id, e.building_id])]);
  if (sigCampus !== signatureCampus) {
    const etaitVide = signatureCampus === "";
    signatureCampus = sigCampus;
    construireCampus();
    if (mode === "batiment") afficherExterieurs(false, batimentOuvert);
    if (etaitVide) vueCampus(true);
  } else {
    mettreAJourEtatsCampus();
  }

  if (mode === "batiment") {
    if (!donnees.batiments.some((b) => b.id === batimentOuvert)) { retourCampus(); return; }
    const ids = new Set(sallesDe(batimentOuvert).map((s) => s.id));
    const sigInt = JSON.stringify([
      etages.filter((e) => e.building_id === batimentOuvert).map((e) => [e.id, e.code, e.level_number]),
      salles.filter((s) => ids.has(s.id)).map((s) => [s.id, s.floor_id, s.room_code, s.name]),
      donnees.capteurs.filter((c) => ids.has(c.room_id)).map((c) => [c.id, c.room_id, etatVisuel(c)]),
    ]);
    if (sigInt !== signatureInterieur) {
      signatureInterieur = sigInt;
      construireInterieur();
      majPanneauNavigation();
    } else {
      mettreAJourBadges();
    }
  }

  if (!premierChargement) {
    const avant = new Map(anciens.map((c) => [c.id, c.last_seen]));
    for (const c of donnees.capteurs) {
      if (c.last_seen && avant.has(c.id) && avant.get(c.id) !== c.last_seen) nouveauMessage(c);
    }
  }
  premierChargement = false;
  compter();
  if (selection) afficherInfos(selection);
  document.getElementById("maj").textContent = "Mis à jour à " + new Date().toLocaleTimeString("fr-FR");
}

async function demarrer() {
  redimensionner();
  animer();
  await rafraichir();
  majPanneauNavigation();
  const ouvrir = Number(new URLSearchParams(window.location.search).get("batiment"));
  if (ouvrir && lots.has(ouvrir)) ouvrirBatiment(ouvrir);
  setInterval(() => rafraichir().catch(() => {}), 3000);
  setInterval(() => chargerMesures(), 4000);
  chargerAlarmesVue();
  setInterval(chargerAlarmesVue, 4000);
}

demarrer().catch((e) => afficherMessage(message, e.message, "erreur"));
