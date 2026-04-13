"""
生成 Chrome 插件所需的 PNG 图标
运行: python generate_icons.py
"""
import struct
import zlib
import os

def make_png(width, height, pixels):
    """手动创建PNG文件（不依赖第三方库）"""
    def chunk(name, data):
        c = name + data
        return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xffffffff)

    # IHDR
    ihdr_data = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    ihdr = chunk(b'IHDR', ihdr_data)

    # IDAT - raw scanlines with filter byte
    raw_data = b''
    for y in range(height):
        raw_data += b'\x00'  # filter type: None
        for x in range(width):
            r, g, b = pixels[y][x]
            raw_data += bytes([r, g, b])

    compressed = zlib.compress(raw_data)
    idat = chunk(b'IDAT', compressed)

    # IEND
    iend = chunk(b'IEND', b'')

    return b'\x89PNG\r\n\x1a\n' + ihdr + idat + iend

def draw_icon(size):
    """绘制图标像素数据"""
    pixels = [[(0, 0, 0)] * size for _ in range(size)]

    # 圆角矩形背景 (蓝色 #4285f4)
    bg_r, bg_g, bg_b = 66, 133, 244
    radius = max(2, size // 6)

    for y in range(size):
        for x in range(size):
            # 圆角检测
            in_corner = False
            corners = [
                (radius, radius), (size - 1 - radius, radius),
                (radius, size - 1 - radius), (size - 1 - radius, size - 1 - radius)
            ]
            for cx, cy in corners:
                if (x - cx) ** 2 + (y - cy) ** 2 > radius ** 2:
                    # 检查是否在角落区域
                    if (x < radius or x >= size - radius) and (y < radius or y >= size - radius):
                        in_corner = True
                        break

            if in_corner:
                pixels[y][x] = (255, 255, 255)  # 白色背景
            else:
                pixels[y][x] = (bg_r, bg_g, bg_b)

    # 绘制 PDF 图标 - 文件形状 (白色)
    margin = max(2, size // 8)
    fold = max(2, size // 5)

    # 文件主体
    left = margin
    right = size - margin - 1
    top = margin
    bottom = size - margin - 1

    # 填充文件主体
    for y in range(top, bottom + 1):
        for x in range(left, right + 1):
            pixels[y][x] = (255, 255, 255)

    # 折角 (深蓝色)
    fold_x = right - fold
    fold_y = top + fold
    for y in range(top, fold_y):
        for x in range(fold_x, right + 1):
            if (x - fold_x) + (y - top) < fold:
                pixels[y][x] = (bg_r, bg_g, bg_b)
            else:
                pixels[y][x] = (150, 180, 240)

    # 绘制 "PDF" 文字 (简单像素字体，红色)
    if size >= 32:
        text_color = (220, 50, 50)
        text_y = top + fold + (bottom - top - fold) // 4
        text_x = left + (right - left) // 6

        # 简单的线条表示文字
        bar_h = max(1, size // 20)
        bar_w = (right - left) * 3 // 5
        bar_spacing = max(2, size // 12)

        for i in range(3):
            y0 = text_y + i * bar_spacing
            for dy in range(bar_h):
                for dx in range(bar_w):
                    ny, nx = y0 + dy, text_x + dx
                    if 0 <= ny < size and 0 <= nx < size:
                        pixels[ny][nx] = text_color

    return pixels

# 生成三个尺寸的图标
sizes = [16, 48, 128]
icons_dir = os.path.dirname(os.path.abspath(__file__))

for sz in sizes:
    pixels = draw_icon(sz)
    png_data = make_png(sz, sz, pixels)
    out_path = os.path.join(icons_dir, f'icon{sz}.png')
    with open(out_path, 'wb') as f:
        f.write(png_data)
    print(f"Generated: {out_path} ({sz}x{sz})")

print("图标生成完成！")
