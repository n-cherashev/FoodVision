"""FastAPI app: the web page, MJPEG video stream, and table editing API."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

import cv2
import numpy as np
import uvicorn
from fastapi import Body, FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from config import PROJECT_ROOT, REGIONS_CONFIG_PATH, get_demo_videos_dir, settings
from counting.load_regions import load_zones
from database.connection import init_database
from database.repository import load_active_zones, save_active_zones, sync_tables
from services.camera_connector import MockCameraSpec, camera_manager
from services.excel_report import build_excel_report_bytes
from video_processing import (
    get_frame_at,
    get_latest_raw_frame,
    get_restaurant_status,
    reload_processor_zones,
    set_video_path,
    start_processing,
    stop_processing,
    stream_frames,
)

FRONTEND_DIR = PROJECT_ROOT / "frontend"
VIDEOS_DIR = PROJECT_ROOT / "videos"

logger = logging.getLogger(__name__)


def _prepare_database():
    """Create the schema and synchronize the tables before processing starts."""
    init_database()
    active_zones = load_active_zones()
    sync_tables([(zone["name"], zone["max"]) for zone in active_zones])


class ConnectionCloseMiddleware:
    """Advertise single-use connections: every response ends its connection."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_close(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append((b"connection", b"close"))
                message = dict(message, headers=headers)
            await send(message)

        await self.app(scope, receive, send_with_close)


@asynccontextmanager
async def lifespan(app: FastAPI):
    _prepare_database()
    try:
        await camera_manager.auto_start_if_configured()
    except Exception:
        logger.exception("Auto-starting mock cameras failed")
    try:
        yield
    finally:
        await camera_manager.stop_all()
        stop_processing()


app = FastAPI(title="FoodVision Video Analytics", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

app.add_middleware(ConnectionCloseMiddleware)

# Static assets for the dashboard (HTML/CSS/JS in frontend/).
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

if VIDEOS_DIR.exists():
    app.mount("/videos", StaticFiles(directory=VIDEOS_DIR), name="videos")

demo_dir = get_demo_videos_dir()
if demo_dir.exists():
    app.mount("/demo", StaticFiles(directory=demo_dir), name="demo")


@app.get("/")
def index():
    if (FRONTEND_DIR / "index.html").exists():
        return FileResponse(FRONTEND_DIR / "index.html")
    return {"message": "FoodVision Video Analytics Service"}


@app.get("/stream")
def stream(mode: str = "video"):
    """MJPEG stream. mode can be 'video' (default, video only), 'dashboard', or 'combined'."""
    return StreamingResponse(
        stream_frames(mode=mode),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/stream/video")
def stream_video():
    """Dedicated video-only stream (clean camera feed with detection/polygons, no dashboard sidebar)."""
    return StreamingResponse(
        stream_frames(mode="video"),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/stream/dashboard")
def stream_dashboard():
    """Dedicated visual stream of the restaurant status dashboard."""
    return StreamingResponse(
        stream_frames(mode="dashboard"),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/stream/combined")
def stream_combined():
    """Combined stream with video and dashboard sidebar side-by-side."""
    return StreamingResponse(
        stream_frames(mode="combined"),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/api/restaurant/status")
def get_restaurant_status_endpoint():
    """Return real-time restaurant metrics (table occupancy, guest count, table statuses)."""
    return get_restaurant_status()


@app.get("/api/video/info")
def get_video_info():
    """Return info about the active video file."""
    from video_processing import VIDEO_PATH as current_path
    p = Path(current_path)
    return {
        "filename": p.name,
        "path": str(p),
        "url": f"/videos/{p.name}" if (VIDEOS_DIR / p.name).exists() else None,
    }


@app.get("/api/video/frame")
def get_video_frame(time: float | None = None):
    """Retrieve a single frame from the video stream or specified timestamp as JPEG."""
    frame = None
    ts = 0.0
    if time is not None:
        frame = get_frame_at(time)
        ts = time
    else:
        frame, ts = get_latest_raw_frame()
        if frame is None:
            frame = get_frame_at(0.0)
            ts = 0.0

    if frame is None:
        raise HTTPException(status_code=404, detail="Frame not available yet")

    ret, jpeg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ret:
        raise HTTPException(status_code=500, detail="Failed to encode frame")

    return Response(
        content=jpeg.tobytes(),
        media_type="image/jpeg",
        headers={
            "X-Video-Time": str(ts),
            "X-Frame-Width": str(frame.shape[1]),
            "X-Frame-Height": str(frame.shape[0]),
            "Access-Control-Expose-Headers": "X-Video-Time, X-Frame-Width, X-Frame-Height",
        },
    )


@app.get("/api/video/list")
def list_videos():
    """List available video files in the videos directory."""
    if not VIDEOS_DIR.exists():
        return {"videos": []}
    extensions = {".mp4", ".mov", ".mkv", ".avi", ".webm"}
    files = [f.name for f in VIDEOS_DIR.iterdir() if f.is_file() and f.suffix.lower() in extensions]
    return {"videos": sorted(files)}


@app.post("/api/video/upload")
async def upload_video(file: UploadFile = File(...)):
    """Upload a new video file and switch playback to it."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Filename required")
    out_dir = PROJECT_ROOT / "videos"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / file.filename

    with open(out_path, "wb") as f:
        while chunk := await file.read(1024 * 1024):
            f.write(chunk)

    set_video_path(str(out_path))
    return {
        "success": True,
        "filename": file.filename,
        "video_path": str(out_path),
    }


@app.post("/api/video/select")
def select_video(payload: dict):
    """Switch active video to an existing file in videos directory."""
    filename = payload.get("filename")
    if not filename:
        raise HTTPException(status_code=400, detail="Filename required")
    clean_name = Path(filename).name
    video_path = VIDEOS_DIR / clean_name
    if not video_path.exists():
        raise HTTPException(status_code=404, detail=f"Video file '{clean_name}' not found")
    set_video_path(str(video_path))
    return {"success": True, "filename": clean_name, "video_path": str(video_path)}


@app.post("/api/tables/autodetect")
async def autodetect_tables(time: float | None = None, file: UploadFile | None = None):
    """Detect dining tables in the specified frame or uploaded image."""
    if file is not None:
        contents = await file.read()
        arr = np.frombuffer(contents, np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    elif time is not None:
        frame = get_frame_at(time)
    else:
        frame, _ = get_latest_raw_frame()
        if frame is None:
            frame = get_frame_at(0.0)

    if frame is None:
        raise HTTPException(status_code=400, detail="No frame available for detection")

    from services.table_detector import TableDetector

    detector = TableDetector()
    detected = detector.detect_tables(frame)
    h, w = frame.shape[:2]
    return {"tables": detected, "frame_width": w, "frame_height": h}


@app.get("/api/tables/zones")
@app.get("/api/tables")
def get_tables(restaurant_id: str | None = None):
    """Return currently active table zones from DB."""
    return load_active_zones(
        restaurant_id=restaurant_id,
        fallback_to_file=(restaurant_id is None or restaurant_id == "default"),
    )


@app.post("/api/tables/reload")
async def reload_tables(payload: dict | list | None = None, restaurant_id: str = "default"):
    """Save updated zones to DB and hot-reload them into the video processor."""
    zones = None
    if isinstance(payload, list):
        zones = payload
    elif isinstance(payload, dict):
        zones = payload.get("tables") or payload.get("zones")
        restaurant_id = payload.get("restaurantId") or payload.get("restaurant_id") or restaurant_id

    if zones is not None:
        save_active_zones(zones, restaurant_id=restaurant_id)

    if restaurant_id != "default":
        await camera_manager.reload_camera_zones(restaurant_id, "hall-01")
    else:
        reload_processor_zones(zones)
    active = load_active_zones(restaurant_id=restaurant_id, fallback_to_file=False)
    return {"success": True, "count": len(active), "zones": active}


@app.get("/api/cameras")
def list_mock_cameras():
    """List configured camera connectors and their pipeline status."""
    return {"cameras": camera_manager.list_cameras()}


@app.post("/api/cameras")
def upsert_camera_endpoint(payload: dict):
    """Register or update an MP4/RTSP/HTTP camera connector in DB and runtime."""
    venue_id = str(payload.get("venueId") or payload.get("venue_id") or "").strip()
    camera_id = str(payload.get("cameraId") or payload.get("camera_id") or "").strip()
    if not venue_id or not camera_id:
        raise HTTPException(status_code=400, detail="venueId and cameraId are required")
    spec = MockCameraSpec(
        venue_id=venue_id,
        camera_id=camera_id,
        code=str(payload.get("code") or camera_id.upper()),
        name=str(payload.get("name") or camera_id),
        venue_name=str(payload.get("venueName") or payload.get("venue_name") or venue_id),
        video_filename=str(payload.get("videoFilename") or payload.get("video_filename") or ""),
        source_type=str(payload.get("sourceType") or payload.get("source_type") or "mp4").lower(),
        stream_url=str(payload.get("streamUrl") or payload.get("stream_url") or ""),
    )
    return camera_manager.upsert_camera(spec)


@app.delete("/api/cameras/{venue_id}/{camera_id}")
async def delete_camera_endpoint(venue_id: str, camera_id: str):
    await camera_manager.remove_camera(venue_id, camera_id)
    return {"deleted": True, "venueId": venue_id, "cameraId": camera_id}


@app.get("/api/cameras/{venue_id}/{camera_id}")
def get_mock_camera(venue_id: str, camera_id: str):
    try:
        return camera_manager.get_camera_summary(venue_id, camera_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/cameras/{venue_id}/{camera_id}/start")
async def start_mock_camera(venue_id: str, camera_id: str):
    try:
        return await camera_manager.start_camera(venue_id, camera_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/cameras/{venue_id}/{camera_id}/stop")
async def stop_mock_camera(venue_id: str, camera_id: str):
    try:
        return await camera_manager.stop_camera(venue_id, camera_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/cameras/{venue_id}/{camera_id}/reload-zones")
async def reload_mock_camera_zones(venue_id: str, camera_id: str):
    try:
        count = await camera_manager.reload_camera_zones(venue_id, camera_id)
        return {"success": True, "count": count}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/cameras/{venue_id}/{camera_id}/frame")
async def get_mock_camera_frame(venue_id: str, camera_id: str, time: float | None = None):
    try:
        frame, ts = await camera_manager.get_frame_at(venue_id, camera_id, time)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    if frame is None:
        raise HTTPException(status_code=404, detail="Frame not available")

    ret, jpeg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ret:
        raise HTTPException(status_code=500, detail="Failed to encode frame")

    return Response(
        content=jpeg.tobytes(),
        media_type="image/jpeg",
        headers={
            "X-Video-Time": str(ts),
            "X-Frame-Width": str(frame.shape[1]),
            "X-Frame-Height": str(frame.shape[0]),
            "Access-Control-Expose-Headers": "X-Video-Time, X-Frame-Width, X-Frame-Height",
        },
    )


@app.get("/api/cameras/{venue_id}/{camera_id}/video")
def get_mock_camera_video(venue_id: str, camera_id: str):
    try:
        state = camera_manager.get_state(venue_id, camera_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    path = camera_manager.resolve_video_path(state.spec)
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Video '{path.name}' not found")
    return FileResponse(path, media_type="video/mp4", filename=path.name)


@app.post("/api/cameras/{venue_id}/{camera_id}/autodetect")
async def autodetect_mock_camera_tables(venue_id: str, camera_id: str, time: float | None = None):
    try:
        return await camera_manager.autodetect_tables(venue_id, camera_id, time)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.get("/api/cameras/{venue_id}/{camera_id}/stream")
async def stream_mock_camera(venue_id: str, camera_id: str, mode: str = "video"):
    try:
        camera_manager.get_state(venue_id, camera_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return StreamingResponse(
        camera_manager.stream_frames(venue_id, camera_id, mode=mode),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.get("/api/clips/{filename}")
def get_event_clip(filename: str):
    """Serve a recorded event video clip MP4."""
    clean_name = Path(filename).name
    clips_dir = Path(settings.CLIPS_DIR)
    if not clips_dir.is_absolute():
        clips_dir = PROJECT_ROOT / clips_dir
    clip_path = clips_dir / clean_name
    if not clip_path.exists():
        raise HTTPException(status_code=404, detail=f"Clip '{clean_name}' not found")
    return FileResponse(clip_path, media_type="video/mp4", filename=clean_name)


@app.post("/api/reports/excel")
def generate_excel_report(payload: dict = Body(...)):
    """Generate a template-styled .xlsx workbook with native Excel charts."""
    xlsx_bytes = build_excel_report_bytes(payload)
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="restovision-report.xlsx"'},
    )


@app.get("/api/status")
def get_status():
    return {
        "status": "running",
        "device": settings.DEVICE,
        "video_path": settings.VIDEO_PATH,
        "model_path": settings.MODEL_PATH,
        "show_dashboard": settings.SHOW_DASHBOARD,
        "cameras": camera_manager.list_cameras(),
    }


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=5000, timeout_keep_alive=0)
