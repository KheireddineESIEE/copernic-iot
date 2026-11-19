# Connexion à PostgreSQL.
# On ouvre un "pool" : un petit stock de connexions toujours prêtes,
# pour ne pas rouvrir une connexion à chaque requête.
import os

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

DATABASE_URL = os.environ["DATABASE_URL"]

pool = ConnectionPool(
    DATABASE_URL,
    min_size=1,
    max_size=5,
    kwargs={"row_factory": dict_row},  # chaque ligne revient sous forme de dictionnaire
    open=False,
)
