import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

SECRET_KEY = os.environ.get("API_SECRET_KEY") or secrets.token_urlsafe(32)
SERVICE_TOKEN = os.environ.get("API_SERVICE_TOKEN", "")
TOKEN_HOURS = float(os.environ.get("TOKEN_HOURS", "8"))
ITERATIONS = 200_000

bearer = HTTPBearer(auto_error=False)


def hacher_mot_de_passe(mot_de_passe: str) -> str:
    sel = secrets.token_bytes(16)
    empreinte = hashlib.pbkdf2_hmac("sha256", mot_de_passe.encode(), sel, ITERATIONS)
    return f"pbkdf2_sha256${ITERATIONS}${base64.b64encode(sel).decode()}${base64.b64encode(empreinte).decode()}"


def verifier_mot_de_passe(mot_de_passe: str, stocke: str) -> bool:
    try:
        algo, iterations, sel, empreinte = stocke.split("$")
        if algo != "pbkdf2_sha256":
            return False
        calcul = hashlib.pbkdf2_hmac(
            "sha256", mot_de_passe.encode(), base64.b64decode(sel), int(iterations)
        )
        return hmac.compare_digest(calcul, base64.b64decode(empreinte))
    except (ValueError, TypeError):
        return False


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(texte: str) -> bytes:
    return base64.urlsafe_b64decode(texte + "=" * (-len(texte) % 4))


def _signature(contenu: str) -> str:
    return _b64(hmac.new(SECRET_KEY.encode(), contenu.encode(), hashlib.sha256).digest())


def creer_jeton(user_id: int, email: str, role: str, maintenant: float | None = None) -> tuple[str, int]:
    expire = int((maintenant or time.time()) + TOKEN_HOURS * 3600)
    contenu = _b64(json.dumps({"sub": user_id, "email": email, "role": role, "exp": expire}).encode())
    return f"{contenu}.{_signature(contenu)}", expire


def lire_jeton(jeton: str, maintenant: float | None = None) -> dict | None:
    try:
        contenu, signature = jeton.split(".")
    except ValueError:
        return None
    if not hmac.compare_digest(signature, _signature(contenu)):
        return None
    try:
        donnees = json.loads(_unb64(contenu))
    except (ValueError, json.JSONDecodeError):
        return None
    if donnees.get("exp", 0) < (maintenant or time.time()):
        return None
    return donnees


def utilisateur_connecte(cred: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    if cred is None:
        raise HTTPException(status_code=401, detail="Connexion requise",
                            headers={"WWW-Authenticate": "Bearer"})
    if SERVICE_TOKEN and hmac.compare_digest(cred.credentials, SERVICE_TOKEN):
        return {"email": "service", "role": "service"}
    donnees = lire_jeton(cred.credentials)
    if donnees is None:
        raise HTTPException(status_code=401, detail="Session expirée ou invalide",
                            headers={"WWW-Authenticate": "Bearer"})
    return donnees


def administrateur(utilisateur: dict = Depends(utilisateur_connecte)) -> dict:
    if utilisateur.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Action réservée aux administrateurs")
    return utilisateur
