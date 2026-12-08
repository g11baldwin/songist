from pathlib import Path

ENGINE_VERSION = "0.3.0"
MODULE_VERSION = "0.3.0"
STEMS_MODULE_VERSION = "0.3.0"

ALLOWED_EXTENSIONS = {".wav", ".flac", ".mp3", ".m4a", ".ogg", ".aac"}
MAX_DURATION_SEC = 30 * 60
MAX_UPLOAD_BYTES = 400 * 1024 * 1024
MAX_UPLOAD_MB = MAX_UPLOAD_BYTES // (1024 * 1024)
TARGET_SAMPLE_RATE = 44100
ANALYSIS_SAMPLE_RATE = 44100

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data" / "jobs"
FIXTURES_DIR = ROOT_DIR / "fixtures"
PROJECT_UPLOADS = Path(
    "/cursor/stores/bc-644e54a2-d94c-4379-ae4f-cd8684fd374f/media/uploads"
)
INBOX_DIR = Path.home() / "Songist-Uploads"

FFT_SIZE = 2048
HOP_LENGTH = 512
SPEC_DB_MIN = -80.0
SPEC_DB_MAX = 0.0
SPEC_HEIGHT = 640
SPEC_PX_PER_SEC = 32
SPEC_WIDTH_MIN = 480
SPEC_WIDTH_MAX = 4800
SPEC_MAX_FRAMES = 10000
BAND_POINTS = 240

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
STEMS_MODEL = "htdemucs"
CPU_STEMS_WARNING = (
    "No CUDA GPU on this machine. Hybrid Demucs on CPU often takes 5–20 minutes "
    "for a short mix and much longer for a full song — not interactive. "
    "You can skip stems and keep the fast analysis."
)
VOCAL_ENERGY_THRESHOLD = 0.05
STEM_PRESENT_THRESHOLD = 0.03
VOCAL_RMS_FLOOR = 10 ** (-40 / 20)
