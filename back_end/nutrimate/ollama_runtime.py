"""Start the installed local Ollama service when launching NutriMate on Windows."""
import os
import shutil
import subprocess
import time
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]


def executable():
    candidates = [os.getenv("OLLAMA_EXE"), shutil.which("ollama"),
                  r"D:\Apps\Ollama\ollama.exe",
                  str(Path(os.getenv("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "ollama.exe")]
    return next((path for path in candidates if path and Path(path).is_file()), None)


def start():
    load_dotenv(ROOT / ".env")
    if os.getenv("AI_PROVIDER", "gemini").lower() != "ollama":
        return True
    base = os.getenv("OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")

    def ready():
        try:
            return httpx.get(base + "/api/tags", timeout=2).is_success
        except httpx.HTTPError:
            return False

    if ready():
        print("Ollama is running.")
        return True
    if base not in ("http://127.0.0.1:11434", "http://localhost:11434"):
        print("Configured Ollama service is unavailable; start it on its configured host.")
        return False
    binary = executable()
    if not binary:
        print("Ollama is not installed. See README.md for setup.")
        return False
    environment = dict(os.environ, OLLAMA_NUM_PARALLEL="1", OLLAMA_MAX_LOADED_MODELS="1")
    (ROOT / "data").mkdir(exist_ok=True)
    with (ROOT / "data" / "ollama-server.log").open("ab") as output:
        subprocess.Popen([binary, "serve"], env=environment, stdout=output,
                         stderr=subprocess.STDOUT,
                         creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
    for _ in range(30):
        if ready():
            print("Ollama started in the background.")
            return True
        time.sleep(0.5)
    print("Ollama did not start. Check data/ollama-server.log.")
    return False


if __name__ == "__main__":
    raise SystemExit(0 if start() else 1)
