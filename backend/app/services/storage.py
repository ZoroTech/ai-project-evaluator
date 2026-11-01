"""Zip validation + Supabase Storage for project uploads.

Validation: zip-slip rejection, size/file-count caps, SHA-256 manifest,
file-level diffs, code-text extraction. Persistence: private Supabase
bucket. If Supabase is unconfigured, uploads fail with a clear 503 —
never a fake success, never a silent local fallback.
"""
import hashlib
import io
import os
import zipfile

from ..core.config import (
    MAX_UPLOAD_ZIP_MB, MAX_UNCOMPRESSED_MB, MAX_UPLOAD_FILE_COUNT,
    SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_BUCKET,
)

MAX_ZIP_SIZE_BYTES = MAX_UPLOAD_ZIP_MB * 1024 * 1024
MAX_UNCOMPRESSED_SIZE_BYTES = MAX_UNCOMPRESSED_MB * 1024 * 1024
MAX_FILE_COUNT = MAX_UPLOAD_FILE_COUNT


class UploadRejected(Exception):
    """Message is safe to show directly to the user."""


class StorageNotConfigured(Exception):
    pass


def _is_safe_member_name(name: str) -> bool:
    if name.startswith("/") or name.startswith("\\\\"):
        return False
    normalized = os.path.normpath(name)
    if normalized.startswith("..") or os.path.isabs(normalized):
        return False
    return True


def validate_and_read_manifest(zip_bytes: bytes) -> list:
    if len(zip_bytes) > MAX_ZIP_SIZE_BYTES:
        raise UploadRejected(f"Zip file is too large (max {MAX_ZIP_SIZE_BYTES // (1024 * 1024)}MB)")
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile:
        raise UploadRejected("That doesn't look like a valid .zip file")

    infos = zf.infolist()
    if len(infos) > MAX_FILE_COUNT:
        raise UploadRejected(f"Too many files in the zip (max {MAX_FILE_COUNT})")
    total_uncompressed = sum(i.file_size for i in infos)
    if total_uncompressed > MAX_UNCOMPRESSED_SIZE_BYTES:
        raise UploadRejected("Uncompressed contents too large (max "
                             f"{MAX_UNCOMPRESSED_SIZE_BYTES // (1024 * 1024)}MB)")

    manifest = []
    for info in infos:
        if info.is_dir():
            continue
        if not _is_safe_member_name(info.filename):
            raise UploadRejected(f"Unsafe file path in zip: {info.filename}")
        with zf.open(info) as f:
            content = f.read()
        manifest.append({
            "name": info.filename, "size": info.file_size,
            "hash": hashlib.sha256(content).hexdigest(),
        })
    return manifest


def compute_diff(old_manifest, new_manifest):
    old_by_name = {f["name"]: f for f in (old_manifest or [])}
    new_by_name = {f["name"]: f for f in (new_manifest or [])}
    added = sorted(n for n in new_by_name if n not in old_by_name)
    removed = sorted(n for n in old_by_name if n not in new_by_name)
    modified = sorted(
        n for n in new_by_name
        if n in old_by_name and new_by_name[n]["hash"] != old_by_name[n]["hash"]
    )
    return added, modified, removed


TEXT_EXTENSIONS = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".java", ".c", ".cpp", ".h", ".hpp",
    ".cs", ".go", ".rb", ".php", ".swift", ".kt", ".html", ".css", ".scss",
    ".md", ".txt", ".json", ".yaml", ".yml", ".sql",
}
SKIP_DIR_MARKERS = ("node_modules/", "__pycache__/", ".git/", "venv/", "dist/", "build/")
MAX_EXTRACTED_TEXT_CHARS = 200_000


def extract_code_text_from_bytes(zip_bytes: bytes) -> str:
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except (zipfile.BadZipFile, ValueError):
        return ""
    chunks, total = [], 0
    for info in zf.infolist():
        if info.is_dir():
            continue
        name_lower = info.filename.lower()
        if any(m in name_lower for m in SKIP_DIR_MARKERS):
            continue
        if not any(name_lower.endswith(ext) for ext in TEXT_EXTENSIONS):
            continue
        if info.file_size > 500_000:
            continue
        try:
            content = zf.read(info).decode("utf-8", errors="ignore")
        except Exception:
            continue
        chunks.append(content)
        total += len(content)
        if total > MAX_EXTRACTED_TEXT_CHARS:
            break
    return "\n".join(chunks)[:MAX_EXTRACTED_TEXT_CHARS]


def storage_configured() -> bool:
    return bool(SUPABASE_URL and SUPABASE_SERVICE_KEY)


def _client():
    if not storage_configured():
        raise StorageNotConfigured(
            "Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_KEY)."
        )
    from supabase import create_client
    return create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)


def upload_zip(key: str, zip_bytes: bytes) -> str:
    client = _client()
    client.storage.from_(SUPABASE_BUCKET).upload(
        key, zip_bytes, {"content-type": "application/zip", "upsert": "true"}
    )
    return key


def download_bytes(key: str) -> bytes:
    return _client().storage.from_(SUPABASE_BUCKET).download(key)
