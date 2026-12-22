"""Slow work: a background thread on a normal server, or inside the request where nothing may run after the response."""
import threading

from ..config import SERVERLESS


def start(fn, *args):
    if SERVERLESS:
        fn(*args)
    else:
        threading.Thread(target=fn, args=args, daemon=True).start()
