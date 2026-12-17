import os
from pathlib import Path

ENGINE_VERSION = "0.2.0"
MODULE_VERSION = "0.2.0"
STEMS_MODULE_VERSION = "0.2.0"

ALLOWED_EXTENSIONS = {".wav", ".flac", ".mp3", ".m4a", ".ogg", ".aac"}
MAX_DURATION_SEC = 8 * 60
MAX_UPLOAD_BYTES = 80 * 1024 * 1024
TARGET_SAMPLE_RATE = 44100
ANALYSIS_SAMPLE_RATE = 44100

ROOT_DIR = Path(__file__).resolve().parent.parent
CHECKOUT_JOBS_DIR = ROOT_DIR / "data" / "jobs"
FIXTURES_DIR = ROOT_DIR / "fixtures"
# Try Live project media. Only used if that folder already exists; never created here.
_TRY_LIVE_UPLOADS = Path(
    "/cursor/stores/bc-644e54a2-d94c-4379-ae4f-cd8684fd374f/media/uploads"
)


def inbox_dir() -> Path:
    raw = os.environ.get("SONGIST_INBOX", "").strip()
    if raw:
        return Path(raw).expanduser()
    return Path.home() / "Songist-Uploads"


def _normalize_jobs_dir(path: Path) -> Path:
    path = path.expanduser()
    return path if path.name == "jobs" else path / "jobs"


def resolve_data_dir(*, home: Path | None = None) -> Path:
    """Jobs folder. Survives uvicorn restart and a new git checkout.

    SONGIST_DATA_DIR wins (a `jobs` folder, or a parent that contains `jobs`).
    Cursor cloud VMs keep checkout-relative `services/analyze/data/jobs`.
    A Mac defaults to `~/Songist-Data/jobs` so Past is not emptied by a new clone.
    """
    raw = os.environ.get("SONGIST_DATA_DIR", "").strip()
    if raw:
        return _normalize_jobs_dir(Path(raw))
    home_path = Path(home or Path.home()).expanduser()
    home_posix = home_path.as_posix()
    forced = os.environ.get("SONGIST_THIS_COMPUTER", "").strip().lower()
    if forced in {"0", "false", "no", "cloud"}:
        return CHECKOUT_JOBS_DIR
    if forced in {"1", "true", "yes", "local"}:
        return home_path / "Songist-Data" / "jobs"
    if home_posix == "/home/ubuntu" or home_posix.startswith("/home/ubuntu/"):
        return CHECKOUT_JOBS_DIR
    return home_path / "Songist-Data" / "jobs"


DATA_DIR = resolve_data_dir()


def is_cloud_agent(*, home: Path | None = None) -> bool:
    """True when this API is a Cursor cloud VM, not Gary's Mac (or another local machine).

    SONGIST_THIS_COMPUTER=1 forces local inbox (developer override).
    SONGIST_THIS_COMPUTER=0 forces cloud (no inbox listing).
    """
    forced = os.environ.get("SONGIST_THIS_COMPUTER", "").strip().lower()
    if forced in {"1", "true", "yes", "local"}:
        return False
    if forced in {"0", "false", "no", "cloud"}:
        return True
    home_posix = Path(home or Path.home()).expanduser().as_posix()
    if home_posix == "/home/ubuntu" or home_posix.startswith("/home/ubuntu/"):
        return True
    data = DATA_DIR.as_posix()
    if "/agent/repos" in data or data.startswith("/cursor/stores"):
        return True
    return False


def project_uploads() -> Path | None:
    """Optional extra drop folder. Missing paths are ignored so a Mac install does not mkdir /cursor."""
    raw = os.environ.get("SONGIST_PROJECT_UPLOADS", "").strip()
    if raw:
        path = Path(raw).expanduser()
        return path if path.is_dir() else None
    if _TRY_LIVE_UPLOADS.is_dir():
        return _TRY_LIVE_UPLOADS
    return None


FFT_SIZE = 2048
HOP_LENGTH = 512
SPEC_DB_MIN = -80.0
SPEC_DB_MAX = 0.0
SPEC_HEIGHT = 512
SPEC_PX_PER_SEC = 24
SPEC_WIDTH_MIN = 480
SPEC_WIDTH_MAX = 2400
BAND_POINTS = 160

BANDS = [
    ("sub", 20, 60),
    ("bass", 60, 250),
    ("low-mid", 250, 500),
    ("mid", 500, 2000),
    ("high-mid", 2000, 4000),
    ("presence", 4000, 6000),
    ("air", 6000, 20000),
]

STEM_NAMES = ("vocals", "drums", "bass", "other")
STEM_NAMES_6 = ("vocals", "drums", "bass", "guitar", "piano", "other")
ALL_STEM_NAMES = ("vocals", "drums", "bass", "guitar", "piano", "other")
STEMS_MODEL = "htdemucs"
STEMS_MODEL_6 = "htdemucs_6s"
STEMS_MISSING_WARNING = (
    "Demucs is not installed in the analyze venv, so 4-stem and 6-stem cannot "
    "run, and the lyric timeline stays empty until a vocal stem exists. From "
    "services/analyze use that folder's .venv (not system pip): "
    ".venv/bin/pip install torch torchaudio   then "
    ".venv/bin/pip install -r requirements-stems.txt. "
    "macOS: those two lines (PyPI). Linux CPU: add "
    "--index-url https://download.pytorch.org/whl/cpu on the torch line. "
    "Then restart the analyze API and refresh the browser."
)
CPU_STEMS_WARNING = (
    "No CUDA GPU on this machine. Hybrid Demucs on CPU often takes 5–20 minutes "
    "for a real mix — not interactive. You can skip stems and keep the fast analysis."
)
CPU_STEMS_6_WARNING = (
    "Six-stem Hybrid Demucs on CPU is slower than four-stem. Guitar and piano "
    "are estimates with more leakage. You can skip and keep the fast analysis."
)
VOCAL_ENERGY_THRESHOLD = 0.05
STEM_PRESENT_THRESHOLD = 0.03
VOCAL_RMS_FLOOR = 10 ** (-40 / 20)
