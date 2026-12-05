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
    DISH_DETECTION_CONF: float = 0.20
    DISH_BOOTSTRAP_SECONDS: float = 2.5
    DISH_BOOTSTRAP_INTERVAL: float = 0.4
    DISH_CHECK_INTERVAL_SECONDS: float = 1.5
    SEAT_CONFIRM_SECONDS: float = 2.0
    APPROACH_MIN_SECONDS: float = 4.0
    APPROACH_LEAVE_GRACE_SECONDS: float = 2.0
    SLA_WAIT_SECONDS: float = 300.0
    DEPARTURE_CONFIRM_SECONDS: float = 4.0
    CLEANING_MIN_SECONDS: float = 6.0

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
