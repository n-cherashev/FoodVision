from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REGIONS_CONFIG_PATH = PROJECT_ROOT / "config" / "regions.json"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(PROJECT_ROOT / ".env"))

    VIDEO_PATH: str = "videos/Cctv-Resturant-Demo.mp4"
    MODEL_PATH: str = "models/yolo11x-pose.pt"
    TABLE_MODEL_PATH: str = "models/yolo11x.onnx"
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/foodvision"
    SESSION_ID: str = "live-stream"
    DEVICE: str = "auto"
    HALF: bool | None = None
    INFERENCE_STRIDE: int = Field(1, ge=1)
    ASYNC_INFERENCE: bool = False
    STREAM_FPS: float = Field(0.0, ge=0.0)
    TORCH_NUM_THREADS: int = Field(0, ge=0)
    DEMO_VIDEOS_DIR: str = ""
    AUTO_START_CAMERAS: bool = False
    CONF: float = 0.25
    IOU: float = 0.50
    IMGSZ: int = 960
    COUNT_INCREASE_DELAY: float = 1.0
    COUNT_DECREASE_DELAY: float = 5.0
    COUNT_EMPTY_DELAY: float = 4.0
    COUNT_HISTORY_SIZE: int = 10

    # Waiter / service lifecycle thresholds (Block A)
    SERVICE_ZONE_BUFFER_PX: float = 70.0
    DISH_DETECTION_CONF: float = 0.36
    DISH_BOOTSTRAP_SECONDS: float = 2.5
    DISH_BOOTSTRAP_INTERVAL: float = 0.4
    DISH_CHECK_INTERVAL_SECONDS: float = 1.5
    DISH_IMGSZ: int = 640
    DISH_SMOOTHING_WINDOW: int = 5
    DISH_SMOOTHING_MIN_HITS: int = 3
    DISH_BASELINE_MIN_SAMPLES: int = 2
    DISH_STATIC_BASELINE_MAX_CONF: float = 0.50
    CUSTOM_DISH_MODEL_PATH: str = ""
    CUSTOM_DISH_CONF: float = 0.32
    BELONGINGS_DETECTION_CONF: float = 0.32
    BELONGINGS_AFTER_LEAVE_SECONDS: float = 2.0
    BELONGINGS_CONFIRM_SECONDS: float = 3.0
    BELONGINGS_REMOVAL_GRACE_SECONDS: float = 2.0
    SEAT_CONFIRM_SECONDS: float = 2.0
    APPROACH_MIN_SECONDS: float = 4.0
    APPROACH_LEAVE_GRACE_SECONDS: float = 2.0
    SLA_WAIT_SECONDS: float = 300.0
    DEPARTURE_CONFIRM_SECONDS: float = 4.0
    CLEANING_MIN_SECONDS: float = 6.0
    CLEAN_CONFIRM_SECONDS: float = 5.0
    MIN_USED_VISIT_SECONDS: float = 120.0
    WAITER_GUEST_STAND_COOLDOWN_SECONDS: float = 25.0
    WAITER_MIN_TRAVEL_PX: float = 50.0
    CLIP_PRE_SECONDS: float = 10.0
    CLIP_POST_SECONDS: float = 5.0
    CLIPS_DIR: str = "data/clips"
    POST_OFF_LIMIT_SECONDS: float = 300.0
    POST_BREAK_LIMIT_SECONDS: float = 900.0
    POST_PHONE_SECONDS: float = 180.0
    POST_PHONE_CONF: float = 0.30
    QUALITY_MIN_BRIGHTNESS: float = 18.0
    QUALITY_MAX_BRIGHTNESS: float = 242.0
    QUALITY_MIN_CONTRAST_STD: float = 8.0
    QUALITY_MIN_LAPLACIAN_VAR: float = 12.0
    QUALITY_MIN_FPS: float = 4.0
    QUALITY_STALE_SECONDS: float = 5.0
    BACKEND_BASE_URL: str = ""

    SAVE_OUTPUT_VIDEO: bool = False
    OUTPUT_VIDEO_PATH: str = "videos/output/restaurant_analysis_output.mp4"
    RESIZE_VIDEO: bool = False
    VIDEO_WIDTH: int = Field(1280, gt=0)
    SHOW_DASHBOARD: bool = True
    DASHBOARD_WIDTH: int = Field(240, gt=0)

    @field_validator("OUTPUT_VIDEO_PATH")
    @classmethod
    def _resolve_output_path(cls, value: str) -> str:
        """Relative output paths resolve against the project root, not the CWD."""
        path = Path(value)
        if not path.is_absolute():
            path = PROJECT_ROOT / path
        return str(path)


settings = Settings()


def get_demo_videos_dir() -> Path:
    """Resolve directory containing the default mock-connector demo MP4 files."""
    if settings.DEMO_VIDEOS_DIR:
        return Path(settings.DEMO_VIDEOS_DIR)
    in_container = PROJECT_ROOT / "demo"
    if in_container.exists():
        return in_container
    repo_demo = PROJECT_ROOT.parent / "frontend" / "public" / "demo"
    if repo_demo.exists():
        return repo_demo
    return PROJECT_ROOT / "videos"
