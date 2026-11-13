"""
知识库配图处理：缩略图短边 240px（≤20KB），大图长边 960px（≤72KB）。
注：WP13a 将单对均值压至 ~55KB，以确保 900~1200 对高清图集总体积控制在 ≤80MB 内。

用法（任务书要求的方式）：
    uv run --with pillow python tools/kb/resize.py <jobs.json>

jobs.json 结构：
    [{ "src": "...", "thumb": "...", "large": "..." }, ...]

输出一行 JSON 汇总到 stdout：{ "ok": n, "failed": [{src, error}], "files": [{path, bytes}] }
"""
import json
import os
import sys

from PIL import Image, ImageOps, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True

THUMB_SHORT = 240
THUMB_LIMIT = 20 * 1024
LARGE_LONG = 960
LARGE_LIMIT = 72 * 1024
MIN_QUALITY = 38


def load_image(path):
    with Image.open(path) as img:
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        else:
            img.load()
        return img.copy()


def resize_to_short(image, short_side):
    width, height = image.size
    current = min(width, height)
    if current <= short_side:
        return image
    scale = short_side / float(current)
    return image.resize((max(1, round(width * scale)), max(1, round(height * scale))), Image.LANCZOS)


def resize_to_long(image, long_side):
    width, height = image.size
    current = max(width, height)
    if current <= long_side:
        return image
    scale = long_side / float(current)
    return image.resize((max(1, round(width * scale)), max(1, round(height * scale))), Image.LANCZOS)


def save_under_limit(image, path, limit):
    """从高质量往下压，直到文件不超过 limit；压到下限还超就返回负数。"""
    quality = 80
    while quality >= MIN_QUALITY:
        image.save(path, "JPEG", quality=quality, optimize=True, progressive=True)
        size = os.path.getsize(path)
        if size <= limit:
            return size
        quality -= 6
    # 最后再降一档尺寸兜底
    width, height = image.size
    for ratio in (0.85, 0.72, 0.60):
        shrunk = image.resize((max(1, int(width * ratio)), max(1, int(height * ratio))), Image.LANCZOS)
        shrunk.save(path, "JPEG", quality=MIN_QUALITY, optimize=True, progressive=True)
        size = os.path.getsize(path)
        if size <= limit:
            return size
    return -size


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": 0, "failed": [{"src": "", "error": "缺少 jobs.json 路径"}]}, ensure_ascii=False))
        return 1
    with open(sys.argv[1], "r", encoding="utf-8") as handle:
        jobs = json.load(handle)

    files = []
    failed = []
    for job in jobs:
        src = job.get("src")
        try:
            image = load_image(src)
            os.makedirs(os.path.dirname(job["thumb"]), exist_ok=True)
            os.makedirs(os.path.dirname(job["large"]), exist_ok=True)

            thumb = resize_to_short(image, THUMB_SHORT)
            thumb_size = save_under_limit(thumb, job["thumb"], THUMB_LIMIT)
            if thumb_size < 0:
                raise RuntimeError("缩略图压不到 %dKB：%d" % (THUMB_LIMIT // 1024, -thumb_size))

            large = resize_to_long(image, LARGE_LONG)
            large_size = save_under_limit(large, job["large"], LARGE_LIMIT)
            if large_size < 0:
                raise RuntimeError("大图压不到 %dKB：%d" % (LARGE_LIMIT // 1024, -large_size))

            files.append({"path": job["thumb"], "bytes": thumb_size})
            files.append({"path": job["large"], "bytes": large_size})
        except Exception as error:  # noqa: BLE001 - 单个失败不能中断整批
            failed.append({"src": src, "error": str(error)})

    print(json.dumps({"ok": len(jobs) - len(failed), "failed": failed, "files": files}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
