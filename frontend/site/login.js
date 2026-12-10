const message = document.getElementById("message");
const params = new URLSearchParams(window.location.search);

if (params.get("expire")) {
  afficherMessage(message, "Votre session a expiré. Reconnectez-vous pour continuer.", "erreur");
}

document.getElementById("formulaire").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  if (!email || !password) {
    afficherMessage(message, "Renseignez l'email et le mot de passe.", "erreur");
    return;
  }

  const bouton = document.getElementById("btn-connexion");
  bouton.disabled = true;
  bouton.textContent = "Connexion...";
  try {
    const r = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    ouvrirSession(r);
    const retour = params.get("retour");
    window.location.href = retour && retour.startsWith("/") ? retour : "index.html";
  } catch (err) {
    afficherMessage(message, err.message, "erreur");
    bouton.disabled = false;
    bouton.textContent = "Se connecter";
  }
});
