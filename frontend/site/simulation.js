const message = document.getElementById("message");

function heure(iso) {
  return new Date(iso).toLocaleTimeString("fr-FR");
}

async function chargerEtat() {
  let etat;
  try {
    etat = await api("/simulation");
  } catch (e) {
    afficherMessage(message, e.message, "erreur");
    return;
  }
  if (message.classList.contains("erreur")) message.className = "message";
  document.getElementById("etat-fumee").innerHTML = etat.fumee_jusqu_a
    ? `<span class="en-cours">En cours jusqu'à ${heure(etat.fumee_jusqu_a)}</span>` : "Pas d'alarme";
  document.getElementById("etat-surchauffe").innerHTML = etat.surchauffe_jusqu_a
    ? `<span class="en-cours">En cours jusqu'à ${heure(etat.surchauffe_jusqu_a)}</span>` : "Température normale";
  const panne = etat.panne || [];
  document.getElementById("etat-panne").innerHTML = panne.length
    ? `<span class="en-cours">En panne : ${panne.map(echapper).join(", ")}</span>` : "Capteur en marche";
  document.getElementById("bouton-panne").textContent = panne.length ? "Remettre le capteur en marche" : "Couper le capteur";
}

document.querySelectorAll("[data-action]").forEach((bouton) => {
  bouton.addEventListener("click", async () => {
    bouton.disabled = true;
    try {
      await api(`/simulation/${bouton.dataset.action}`, { method: "POST" });
      afficherMessage(message, `« ${bouton.textContent} » : c'est envoyé. Le résultat apparaît en quelques secondes.`, "succes");
      await chargerEtat();
      setTimeout(chargerAlarmes, 1500);
    } catch (e) {
      afficherMessage(message, e.message, "erreur");
    } finally {
      bouton.disabled = false;
    }
  });
});

chargerEtat();
chargerAlarmes();
setInterval(chargerEtat, 3000);
setInterval(chargerAlarmes, 5000);
