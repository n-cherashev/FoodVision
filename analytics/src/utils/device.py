"""Runtime device resolution for CPU and GPU execution."""

import logging

logger = logging.getLogger(__name__)


def resolve_device(requested: str = "auto") -> str:
    """Resolve requested compute device ('auto', 'cpu', 'cuda', 'cuda:0', 'mps')."""
    normalized = (requested or "auto").strip().lower()
    if normalized != "auto":
        return requested.strip()

    try:
        import torch

        if torch.cuda.is_available():
            return "cuda:0"
    except Exception as exc:
        logger.debug("Torch CUDA availability check failed (%s); falling back to cpu", exc)

    return "cpu"


def resolve_half(device: str, requested_half: bool | None = None) -> bool:
    """Use FP16 only on CUDA devices unless explicitly disabled."""
    is_cuda = device.lower().startswith("cuda")
    if not is_cuda:
        return False
    return True if requested_half is None else bool(requested_half)


def configure_torch_threads(num_threads: int) -> None:
    """Limit PyTorch intra-op CPU threads when running multiple concurrent streams."""
    if num_threads <= 0:
        return
    try:
        import torch

        torch.set_num_threads(num_threads)
    except Exception as exc:
        logger.debug("Could not set torch threads (%s)", exc)


def select_predict_device(model_path: str, resolved_device: str) -> str:
    """Select prediction device compatible with the model format (.pt vs .onnx)."""
    if model_path.lower().endswith(".onnx") and resolved_device.lower().startswith("cuda"):
        try:
            import onnxruntime as ort

            providers = ort.get_available_providers()
            if "CUDAExecutionProvider" not in providers:
                return "cpu"
        except Exception:
            return "cpu"
    return resolved_device
